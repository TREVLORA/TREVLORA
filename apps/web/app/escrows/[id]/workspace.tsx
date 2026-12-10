"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { canClaimAutoApproval, canClaimInactiveRefund, canResolveExpiredDispute, containsNul, encryptDocument, isEncrypted, maxPlaintextBytes, MAX_DELIVERY_BYTES, sha256, TrevloraApiError, TrevloraError, utf8Length, type EscrowDocuments, type EscrowEvent, type EscrowView, type MilestoneView } from "@trevlora/sdk";
import { FundsBar } from "@trevlora/ui";
import { useWallet } from "@/lib/wallet";
import { CONTRACT_ID, NETWORK, deliveryKey, termsKey, tokenSymbol } from "@/lib/config";
import { approvalProgress, approversNotice, needsMoreApprovals, arbiterNotice, withdrawBreakdown, changesRequested, claimableAt, deadlinePassed, halfOf, listItems, reviewPeriodLabel, roleOf, settlement, signInBanner, timeUntil, unreadEvidence, type DocsState, type Role } from "@/lib/escrow-logic";
import { isArchived } from "@/lib/errors";
import { useAction } from "@/lib/use-action";
import { useConfirm } from "@/components/confirm";
import { useAutoRefresh } from "@/lib/use-auto-refresh";
import { downloadText, termsFilename } from "@/lib/terms-file";
import { recipientProblemText, useRecipientCheck } from "@/lib/use-recipient";
import { Address } from "@/components/address";
import { EscrowStatusBadge, MilestoneStatusBadge } from "@/components/status";
import { Button, ButtonLink, Card, Field, Input, Spinner, Textarea } from "@/components/ui";
import { DocContent } from "@/components/doc-content";
import { DocKeyContext, useDocKeyContext } from "@/components/doc-key-context";
import { useDocKey } from "@/lib/use-doc-key";
import { shareLink } from "@/lib/doc-keys";
import { deliveryMode } from "@/lib/doc-view";
import { UnconfirmedNotice } from "@/components/unconfirmed";
import { errorText, useToast } from "@/components/toast";

export function EscrowWorkspace() {
  const { id } = useParams<{ id: string }>();
  const { address, trevlora, docs: docsClient } = useWallet();
  const toast = useToast();
  const confirm = useConfirm();
  const [escrow, setEscrow] = useState<EscrowView | null>(null);
  const [documents, setDocuments] = useState<EscrowDocuments | null>(null);
  const [docsState, setDocsState] = useState<DocsState>("idle");
  const [docsError, setDocsError] = useState<string | null>(null);
  const [events, setEvents] = useState<EscrowEvent[] | null>(null);
  // "missing" means the chain answered that there is no such escrow; "failed" means we couldn't ask.
  const [error, setError] = useState<{ kind: "missing" | "failed" | "archived"; text: string } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [eventsFailed, setEventsFailed] = useState(false);

  const validId = /^\d+$/.test(id) && BigInt(id) > 0n;

  const docKey = useDocKey(validId ? BigInt(id) : null);

  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!validId) return;
    let cancelled = false;
    trevlora
      .getEscrow(BigInt(id))
      .then((e) => {
        if (cancelled) return;
        setEscrow(e);
        setError(null);
        return trevlora.getEvents(e.id, e.createdAt).then(
          (ev) => {
            if (cancelled) return;
            setEvents(ev);
            setEventsFailed(false);
          },
          () => {
            if (cancelled) return;
            setEvents([]);
            setEventsFailed(true);
          },
        );
      })
      .catch((e) => {
        if (cancelled) return;
        const missing = e instanceof TrevloraError && e.code === "EscrowNotFound";
        setError({ kind: missing ? "missing" : isArchived(e) ? "archived" : "failed", text: errorText(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [trevlora, id, validId, version]);

  const isMember = !!escrow && roleOf(escrow, address) !== "viewer";

  // Load stored documents for the parties. Never opens the wallet by itself.
  useEffect(() => {
    if (!escrow || !docsClient || !isMember) return;
    let cancelled = false;
    docsClient
      .getDocuments(escrow.id, { interactive: false })
      .then((d) => {
        if (cancelled) return;
        setDocuments(d);
        setDocsState("idle");
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof TrevloraApiError && e.status === 401) setDocsState("needs-signin");
        else {
          setDocsState("error");
          setDocsError(errorText(e));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [escrow, docsClient, isMember]);

  /** Sign in (wallet prompt) and load documents, or retry after an error. */
  const loadDocuments = useCallback(async () => {
    if (!escrow || !docsClient) return;
    setDocsState("loading");
    try {
      setDocuments(await docsClient.getDocuments(escrow.id));
      setDocsState("idle");
    } catch (e) {
      setDocsState("error");
      setDocsError(errorText(e));
    }
  }, [escrow, docsClient]);

  const { run, pending, unconfirmed, recheck, dismissUnconfirmed } = useAction(reload, reload);
  // Pick up what the other party did, without a manual reload. Not while an action is running.
  useAutoRefresh(reload, pending !== null || unconfirmed !== null);
  // Only the client pays, so only the client needs to know if the freelancer can't receive it.
  const payingClient = !!escrow && roleOf(escrow, address) === "client" && escrow.status === "Funded";
  const recipientProblem = recipientProblemText(
    useRecipientCheck(payingClient ? escrow!.freelancer : null, escrow?.token ?? ""),
    escrow ? tokenSymbol(escrow.token) : "",
  );

  if (validId && error?.kind === "archived") {
    return (
      <Card className="mx-auto max-w-lg space-y-3 py-10 text-center">
        <h1 className="text-lg font-semibold">Escrow #{id} needs to be restored</h1>
        <p className="text-sm text-slate-600">
          The network archives data that nobody has paid to keep alive. This escrow, and any money in it, is safe. It just has to be
          brought back before it can be read or changed. Restoring asks for one signature and costs a small network fee, and it changes
          nothing about the escrow.
        </p>
        {address ? (
          <Button
            loading={restoring}
            onClick={async () => {
              setRestoring(true);
              try {
                await trevlora.restoreEscrow(BigInt(id));
                toast({ kind: "success", message: "Escrow restored." });
                reload();
              } catch (e) {
                toast({ kind: "error", message: errorText(e) });
              } finally {
                setRestoring(false);
              }
            }}
          >
            Restore escrow
          </Button>
        ) : (
          <p className="text-sm text-slate-500">Connect your wallet to restore it.</p>
        )}
      </Card>
    );
  }
  if (validId && error?.kind === "failed" && !escrow) {
    return (
      <Card className="mx-auto max-w-lg py-10 text-center">
        <h1 className="text-lg font-semibold">Couldn&apos;t load escrow #{id}</h1>
        <p className="mt-1 text-sm text-slate-600">{error.text}</p>
        <Button variant="secondary" className="mt-4" onClick={reload}>
          Try again
        </Button>
      </Card>
    );
  }
  if (!validId || error?.kind === "missing") {
    return (
      <Card className="mx-auto max-w-lg py-10 text-center">
        <h1 className="text-lg font-semibold">Escrow not found</h1>
        <p className="mt-1 text-sm text-slate-600">{error?.text ?? "That isn't a valid escrow number."}</p>
        <ButtonLink href="/verify" variant="secondary" className="mt-4">
          Look up another escrow
        </ButtonLink>
      </Card>
    );
  }
  if (!escrow) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Spinner /> Loading escrow #{id} from Stellar…
      </div>
    );
  }

  const role = roleOf(escrow, address);
  const symbol = tokenSymbol(escrow.token);
  const eid = escrow.id;
  const isParty = role === "client" || role === "freelancer";
  const canCancel =
    (escrow.status === "Created" && isParty) ||
    (escrow.status === "Funded" && role === "freelancer" && !escrow.milestones.some((m) => m.status === "Disputed"));

  return (
    <DocKeyContext.Provider value={docKey}>
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/" className="-my-3 inline-block py-3 text-sm text-slate-500 hover:text-slate-800">
            ← Dashboard
          </Link>
          <h1 className="mt-1 flex items-center gap-3 text-2xl font-semibold tracking-tight">
            Escrow #{eid.toString()} <EscrowStatusBadge status={escrow.status} />
          </h1>
          <p className="text-sm text-slate-600">
            Created {escrow.createdAt.toLocaleString()} ·{" "}
            {role === "viewer" ? "You are viewing this escrow publicly" : `You are the ${role}`}
          </p>
        </div>
        <a
          href={`${NETWORK.explorerUrl}/contract/${CONTRACT_ID}`}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-emerald-700 hover:underline"
        >
          View contract on Stellar Expert ↗
        </a>
      </div>

      {unconfirmed && <UnconfirmedNotice unconfirmed={unconfirmed} onRecheck={recheck} onDismiss={dismissUnconfirmed} />}

      {escrow.status === "Created" && (
        <Card className="flex flex-wrap items-center justify-between gap-4 border-sky-200 bg-sky-50">
          <div>
            <p className="font-medium text-sky-950">Waiting for the client to fund this escrow</p>
            <p className="text-sm text-sky-900">
              {role === "client"
                ? `Deposit ${escrow.totalAmount} ${symbol} to lock the payment. The freelancer can start once it's funded.`
                : "The freelancer shouldn't start work until the escrow is funded."}
            </p>
          </div>
          {role === "client" && (
            <Button loading={pending === "fund"} onClick={() => run("fund", "Escrow funded. Payment is locked.", () => trevlora.fundEscrow(eid))}>
              Fund {escrow.totalAmount} {symbol}
            </Button>
          )}
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Amount label="Total" value={escrow.totalAmount} symbol={symbol} />
              <Amount label="Paid to freelancer" value={escrow.releasedAmount} symbol={symbol} />
              <Amount label="Refunded to client" value={escrow.refundedAmount} symbol={symbol} />
              <Amount label="Locked in contract" value={escrow.remainingAmount} symbol={symbol} />
            </div>
            <FundsBar escrow={escrow} showRemaining symbol={symbol} className="mt-4" />
          </Card>

          {arbiterNotice(escrow, role) && (
            <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <strong>Check the arbiter before you start.</strong> {arbiterNotice(escrow, role)}
            </p>
          )}

          {approversNotice(escrow, role) && (
            <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <strong>Payment needs more than the client.</strong> {approversNotice(escrow, role)}
            </p>
          )}
          {needsMoreApprovals(escrow) && role !== "freelancer" && (
            <p role="note" className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
              A milestone is paid once {escrow.approvalThreshold} of {escrow.approvers.length + 1} approvers have approved it: the client and {escrow.approvers.length} other{escrow.approvers.length === 1 ? "" : "s"}.
            </p>
          )}

          {isMember && <SignInBanner state={docsState} hasDocuments={!!documents} onSignIn={loadDocuments} />}

          {isMember && (
            <TermsCard
              escrow={escrow}
              role={role}
              documents={documents}
              state={docsState}
              error={docsError}
              onLoad={loadDocuments}
            />
          )}

          <section className="space-y-3">
            <h2 className="font-medium">Milestones</h2>
            {escrow.milestones.map((m) => (
              <MilestoneRow
                key={m.index}
                escrow={escrow}
                m={m}
                role={role}
                symbol={symbol}
                run={run}
                pending={pending}
                documents={documents}
                events={events}
                onDocsChanged={loadDocuments}
                recipientProblem={recipientProblem}
              />
            ))}
          </section>

          <History events={events} failed={eventsFailed} symbol={symbol} format={(n) => trevlora.format(n, escrow.token)} />
        </div>

        <aside className="min-w-0 space-y-6">
          <Card className="space-y-3">
            <h2 className="font-medium">Parties</h2>
            <Party label="Client" value={escrow.client} />
            <Party label="Freelancer" value={escrow.freelancer} />
            {escrow.arbiter ? <Party label="Arbiter" value={escrow.arbiter} /> : <p className="text-sm text-slate-500">No arbiter</p>}
            <div className="border-t border-slate-100 pt-3">
              <p className="text-xs text-slate-500">Client review period</p>
              <p className="text-sm">{reviewPeriodLabel(escrow.reviewPeriod)}</p>
            </div>
            <div className="border-t border-slate-100 pt-3">
              <p className="text-xs text-slate-500">Token</p>
              <p className="text-sm">
                {symbol} <Address value={escrow.token} />
              </p>
            </div>
          </Card>

          <VerifyBox escrow={escrow} />

          {canCancel && (
            <Card className="space-y-2">
              <h2 className="font-medium">{escrow.status === "Created" ? "Cancel agreement" : "Withdraw from this job"}</h2>
              <p className="text-sm text-slate-600">
                {escrow.status === "Created"
                  ? "Nothing has been deposited yet, so cancelling just closes the agreement."
                  : "Every milestone not yet paid goes back to the client. This can't be undone."}
              </p>
              <Button
                variant="danger"
                loading={pending === "cancel"}
                onClick={async () => {
                  const { lines, total } = withdrawBreakdown(escrow);
                  const funded = escrow.status === "Funded";
                  const ok = await confirm({
                    title: funded ? "Withdraw from this job?" : "Cancel this agreement?",
                    message: funded
                      ? "Every milestone not yet paid goes back to the client. This can't be undone."
                      : "Nothing has been deposited, so this just closes the agreement. This can't be undone.",
                    details: funded
                      ? [
                          ...lines.map((l) => ({
                            label: `${l.title}${l.forfeited ? " (delivered, waiting for review: you give up payment)" : ""}`,
                            value: `${l.amount} ${symbol}`,
                          })),
                          { label: "Refunded to the client", value: `${total} ${symbol}`, emphasis: true },
                        ]
                      : undefined,
                    confirmLabel: funded ? "Withdraw and refund" : "Cancel escrow",
                    cancelLabel: "Keep it",
                    tone: "danger",
                  });
                  if (ok) run("cancel", "Escrow cancelled.", () => trevlora.cancelEscrow(eid));
                }}
              >
                {escrow.status === "Created" ? "Cancel escrow" : "Withdraw and refund client"}
              </Button>
            </Card>
          )}
        </aside>
      </div>
    </div>
    </DocKeyContext.Provider>
  );
}

type Run = ReturnType<typeof useAction>["run"];

function MilestoneRow({
  escrow,
  m,
  role,
  symbol,
  run,
  pending,
  documents,
  events,
  onDocsChanged,
  recipientProblem,
}: {
  escrow: EscrowView;
  m: MilestoneView;
  role: Role;
  symbol: string;
  run: Run;
  pending: string | null;
  documents: EscrowDocuments | null;
  events: EscrowEvent[] | null;
  onDocsChanged: () => void;
  /** Why the freelancer can't be paid right now, if the ledger shows it. Blocks approving. */
  recipientProblem: string | null;
}) {
  const { address, trevlora, docs } = useWallet();
  const docKey = useDocKeyContext();
  const toast = useToast();
  const confirm = useConfirm();
  const [delivery, setDelivery] = useState("");
  const [split, setSplit] = useState("");
  const outcome = settlement(m.amount, split);
  // Over the limit, the fingerprint would go on-chain and the text could never be stored for the client.
  const deliveryHasNul = containsNul(delivery);
  const mode = deliveryMode(documents?.terms?.content, docKey.key);
  // An encrypted delivery is longer than what was typed, and the service's limit applies to the encrypted text.
  const deliveryLimit = mode === "encrypted" ? maxPlaintextBytes(MAX_DELIVERY_BYTES) : MAX_DELIVERY_BYTES;
  const deliveryTooLong = utf8Length(delivery) > deliveryLimit || deliveryHasNul;
  const funded = escrow.status === "Funded";
  const key = (a: string) => `${a}-${m.index}`;
  const id = escrow.id;
  const open = m.status === "Pending" || m.status === "Submitted";
  const isParty = role === "client" || role === "freelancer";
  const refundable = role === "client" && m.status === "Pending" && !m.submission && deadlinePassed(m);
  const claimAt = claimableAt(escrow, m);
  const claimable = canClaimAutoApproval(escrow, m.index);
  const progress = approvalProgress(escrow, m, address);
  const multi = needsMoreApprovals(escrow);
  // The client's approval only records a vote when more are needed, so say so on the button.
  const clientNeedsOthers = multi && progress.have + 1 < progress.need;

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            <span className="text-slate-400">{m.index + 1}.</span> {m.title}
          </p>
          <p className="text-xs text-slate-500">
            {m.deadline ? `Due ${m.deadline.toLocaleDateString()}${deadlinePassed(m) ? " (passed)" : ""}` : "No deadline"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-semibold tabular-nums">
            {m.amount} <span className="text-xs font-medium text-slate-500">{symbol}</span>
          </span>
          <MilestoneStatusBadge status={m.status} />
        </div>
      </div>

      {m.submission && (
        <Deliveries
          escrow={escrow}
          m={m}
          role={role}
          documents={documents}
          onUploaded={onDocsChanged}
        />
      )}
      {funded && claimAt && (
        <p
          className={`rounded-md px-2.5 py-1.5 text-xs ${
            claimable && role === "client" ? "bg-amber-50 font-medium text-amber-900" : "bg-slate-50 text-slate-700"
          }`}
        >
          {role === "client" &&
            (claimable
              ? "The review period has ended. The freelancer can now claim payment. Approve, request changes or dispute now if you object."
              : `Review by ${claimAt.toLocaleString()} (${timeUntil(claimAt)}). After that, the freelancer can claim payment.`)}
          {role === "freelancer" &&
            (claimable
              ? "The client's review period has ended without a response. You can claim payment."
              : `If the client doesn't respond, you can claim payment on ${claimAt.toLocaleString()} (${timeUntil(claimAt)}).`)}
          {(role === "arbiter" || role === "viewer") && `Auto-approval is possible from ${claimAt.toLocaleString()}.`}
        </p>
      )}
      {changesRequested(m, events, documents) && (
        <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
          {role === "freelancer"
            ? "The client asked for changes to your last delivery. Update the work and submit it again."
            : role === "client"
              ? "You asked for changes. Waiting for the freelancer to submit again."
              : "Changes were requested. Waiting for the freelancer to submit again."}
        </p>
      )}
      {m.status === "Disputed" && m.disputedBy && (
        <p className="rounded-md bg-rose-50 px-2.5 py-1.5 text-xs text-rose-900">
          Disputed by the {m.disputedBy === escrow.client ? "client" : "freelancer"}. Payment is frozen until it&apos;s settled
          {escrow.arbiter ? " by a concession or the arbiter." : " by one side conceding."}
        </p>
      )}

      {funded && (
        <div className="flex flex-wrap items-end gap-2">
          {role === "freelancer" && open && (
            <form
              className="flex w-full flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const typed = delivery.trim();
                if (!typed || deliveryTooLong || mode === "needs-key") return;
                void (async () => {
                // The fingerprint on-chain is of what the service stores, so for an encrypted escrow that is the encrypted text.
                const content = mode === "encrypted" ? await encryptDocument(docKey.key!, "delivery", typed) : typed;
                // Keep a local copy so the upload can be retried if the service is unreachable.
                localStorage.setItem(deliveryKey(id, m.index), content);
                run(key("submit"), "Delivery submitted on-chain.", () => trevlora.submitMilestone(id, m.index, content)).then(async (res) => {
                  if (!res) return;
                  setDelivery("");
                  try {
                    await docs?.uploadDelivery(id, m.index, content);
                    localStorage.removeItem(deliveryKey(id, m.index)); // confirmed by the service
                    onDocsChanged();
                  } catch (err) {
                    toast({ kind: "error", message: `Submitted, but the delivery text wasn't saved for the client (${errorText(err)}). Retry from the milestone.` });
                  }
                });
                })();
              }}
            >
              <div className="min-w-60 flex-1">
                <Field
                  label={m.status === "Submitted" ? "Replace delivery" : "Deliver this milestone"}
                  error={deliveryHasNul ? "This text contains a NUL character (U+0000), which can't be stored. Remove it, for example by retyping instead of pasting." : deliveryTooLong ? `Too long: ${utf8Length(delivery).toLocaleString("en-US")} bytes. The limit is ${deliveryLimit.toLocaleString("en-US")}${mode === "encrypted" ? " once encrypted" : ""}. Share a link to the work instead.` : mode === "needs-key" ? "This escrow's documents are encrypted. Unlock the terms above with the escrow's key before you deliver, so your delivery is encrypted too." : undefined}
                  hint={mode === "encrypted" ? "A link or a note describing the work. It is encrypted in your browser with this escrow's key before it is stored, so the document service never sees it." : "A link or a note describing the work. Only its fingerprint goes on-chain. The text itself is shared privately with the client and any arbiter."}
                >
                  <Input value={delivery} onChange={(e) => setDelivery(e.target.value)} placeholder="https://…" />
                </Field>
              </div>
              <Button type="submit" disabled={!delivery.trim() || deliveryTooLong || mode === "needs-key"} loading={pending === key("submit")} className="mb-5">
                Submit delivery
              </Button>
            </form>
          )}

          {multi && m.status === "Submitted" && (
            <p className="w-full text-xs text-slate-600" data-testid="approval-progress">
              {progress.have} of {progress.need} approvals{progress.have > 0 && ` (${m.approvals.map((a) => (a === escrow.client ? "client" : "approver")).join(", ")})`}
            </p>
          )}

          {role === "approver" && m.status === "Submitted" && (
            <>
              {approvalProgress(escrow, m, address).mine ? (
                <p className="text-sm text-slate-600">You approved this delivery. Waiting for the others.</p>
              ) : (
                <Button
                  loading={pending === key("coapprove")}
                  onClick={async () => {
                    const unread = unreadEvidence(m, documents, false);
                    if (
                      unread.length &&
                      !(await confirm({
                        title: "Approve without opening the delivery?",
                        message: `You haven't opened ${listItems(unread)} yet. Your approval counts toward paying ${m.amount} ${symbol} to the freelancer and can't be taken back.`,
                        confirmLabel: "Approve anyway",
                        cancelLabel: "Go back",
                        tone: "danger",
                      }))
                    )
                      return;
                    run(key("coapprove"), "Approved.", () => trevlora.coApproveMilestone(id, m.index, m.submission!));
                  }}
                >
                  Approve this delivery
                </Button>
              )}
            </>
          )}

          {role === "client" && m.status === "Submitted" && (
            <>
              {progress.mine && <p className="w-full text-sm text-slate-600">You approved this delivery. Waiting for the others.</p>}
              {recipientProblem && (
                <p role="alert" className="w-full rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                  You can&apos;t approve this yet. {recipientProblem} Ask the freelancer to fix it, then this will be available.
                </p>
              )}
              {!progress.mine && (
              <Button
                disabled={!!recipientProblem}
                loading={pending === key("approve")}
                onClick={async () => {
                  // Paying can't be undone, so check before releasing money for work that hasn't been read.
                  const unread = unreadEvidence(m, documents, false);
                  if (
                    unread.length &&
                    !(await confirm({
                      title: "Pay without opening the delivery?",
                      message: clientNeedsOthers
                        ? `You haven't opened ${listItems(unread)} yet. Your approval counts toward paying ${m.amount} ${symbol} to the freelancer.`
                        : `You haven't opened ${listItems(unread)} yet. Approving releases ${m.amount} ${symbol} to the freelancer and can't be undone.`,
                      confirmLabel: "Pay anyway",
                      cancelLabel: "Go back",
                      tone: "danger",
                    }))
                  )
                    return;
                  run(key("approve"), clientNeedsOthers ? "Your approval is recorded." : `Approved. ${m.amount} ${symbol} paid to the freelancer.`, () => trevlora.approveMilestone(id, m.index, m.submission!));
                }}
              >
                {clientNeedsOthers ? `Approve (${progress.have + 1} of ${progress.need})` : `Approve and pay ${m.amount} ${symbol}`}
              </Button>
              )}
              <Button
                variant="secondary"
                loading={pending === key("reject")}
                onClick={() => run(key("reject"), "Sent back for changes.", () => trevlora.rejectSubmission(id, m.index))}
              >
                Request changes
              </Button>
            </>
          )}

          {role === "freelancer" && claimable && (
            <Button
              loading={pending === key("claim")}
              onClick={() => run(key("claim"), `${m.amount} ${symbol} claimed after the review period.`, () => trevlora.claimAutoApproval(id, m.index, m.submission!))}
            >
              Claim payment {m.amount} {symbol}
            </Button>
          )}

          {refundable && (
            <Button
              variant="secondary"
              loading={pending === key("refund")}
              onClick={() => run(key("refund"), `${m.amount} ${symbol} refunded to you.`, () => trevlora.claimRefund(id, m.index))}
            >
              Reclaim (deadline passed, nothing delivered)
            </Button>
          )}

          {role === "client" && canClaimInactiveRefund(escrow, m.index) && (
            <Button
              variant="secondary"
              loading={pending === key("inactive")}
              onClick={async () => {
                const ok = await confirm({
                  title: "Take this milestone back?",
                  message: `The freelancer has done nothing for 30 days. ${m.amount} ${symbol} returns to you and this milestone ends.`,
                  confirmLabel: "Take it back",
                  cancelLabel: "Go back",
                  tone: "danger",
                });
                if (ok)
                  run(key("inactive"), `${m.amount} ${symbol} refunded to you.`, () => trevlora.claimInactiveRefund(id, m.index));
              }}
            >
              Reclaim (freelancer silent for 30 days)
            </Button>
          )}

          {isParty && open && (
            <Button
              variant="danger"
              loading={pending === key("dispute")}
              onClick={async () => {
                const ok = await confirm({
                  title: "Raise a dispute?",
                  message: "This milestone's payment will be frozen until it's settled.",
                  confirmLabel: "Raise dispute",
                  cancelLabel: "Go back",
                  tone: "danger",
                });
                if (ok)
                  run(key("dispute"), "Dispute raised. The milestone is frozen.", () => trevlora.raiseDispute(id, m.index));
              }}
            >
              Raise dispute
            </Button>
          )}

          {role !== "viewer" && canResolveExpiredDispute(escrow, m.index) && (
            <Button
              variant="secondary"
              loading={pending === key("timeout")}
              onClick={async () => {
                const ok = await confirm({
                  title: "Split this dispute evenly?",
                  message: `The dispute is more than 14 days old. ${halfOf(m.amount)} ${symbol} goes to the freelancer and the rest to the client. This is final.`,
                  confirmLabel: "Split evenly",
                  cancelLabel: "Go back",
                  tone: "danger",
                });
                if (ok) run(key("timeout"), "Dispute split evenly.", () => trevlora.resolveExpiredDispute(id, m.index));
              }}
            >
              Split evenly (unresolved for 14 days)
            </Button>
          )}
          {m.status === "Disputed" && role === "client" && (
            <Button
              loading={pending === key("resolve")}
              onClick={() => run(key("resolve"), "Dispute settled. Freelancer paid in full.", () => trevlora.resolveDispute(id, m.index, m.amount))}
            >
              Concede: pay freelancer {m.amount} {symbol}
            </Button>
          )}
          {m.status === "Disputed" && role === "freelancer" && (
            <Button
              variant="secondary"
              loading={pending === key("resolve")}
              onClick={() => run(key("resolve"), "Dispute settled. Client refunded.", () => trevlora.resolveDispute(id, m.index, "0"))}
            >
              Concede: refund client {m.amount} {symbol}
            </Button>
          )}
          {m.status === "Disputed" && role === "arbiter" && (
            <form
              className="w-full space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!outcome.ok) return;
                const unread = unreadEvidence(m, documents, true);
                if (
                  unread.length &&
                  !(await confirm({
                    title: "Decide without reading everything?",
                    message: `You haven't read ${listItems(unread)} yet. Resolving is final and moves the money as shown.`,
                    confirmLabel: "Resolve anyway",
                    cancelLabel: "Go back",
                    tone: "danger",
                  }))
                )
                  return;
                run(key("resolve"), "Dispute resolved.", () => trevlora.resolveDispute(id, m.index, outcome.toFreelancer));
              }}
            >
              <p className="text-sm font-medium text-slate-800">Decide how {m.amount} {symbol} is split</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={() => setSplit(m.amount)}>Pay freelancer all</Button>
                <Button type="button" variant="secondary" onClick={() => setSplit(halfOf(m.amount))}>Split in half</Button>
                <Button type="button" variant="secondary" onClick={() => setSplit("0")}>Refund client all</Button>
              </div>
              <Field label={`Amount to freelancer (of ${m.amount})`}>
                <Input value={split} onChange={(e) => setSplit(e.target.value)} inputMode="decimal" placeholder="0" className="sm:w-40" />
              </Field>
              <p className={outcome.ok ? "rounded-lg bg-slate-50 p-3 text-sm text-slate-800" : "text-sm text-slate-500"} aria-live="polite">
                {outcome.ok ? (
                  <>
                    Freelancer gets <strong>{outcome.toFreelancer} {symbol}</strong>. Client gets <strong>{outcome.toClient} {symbol}</strong>. This is final.
                  </>
                ) : (
                  outcome.reason
                )}
              </p>
              <Button type="submit" disabled={!outcome.ok} loading={pending === key("resolve")}>
                Resolve dispute
              </Button>
            </form>
          )}
        </div>
      )}
    </Card>
  );
}

function VerifyBox({ escrow }: { escrow: EscrowView }) {
  const docKey = useDocKeyContext();
  const [text, setText] = useState("");
  const [result, setResult] = useState<string | null>(null);
  // Only mounted client-side after the escrow loads, so localStorage is available.
  const [saved] = useState<string | null>(() =>
    typeof window === "undefined" ? null : localStorage.getItem(termsKey(escrow.id)),
  );

  async function check() {
    const h = (await sha256(text)).toString("hex");
    if (h === escrow.termsHash) return setResult("✓ Matches the terms recorded for this escrow.");
    const m = escrow.milestones.find((x) => x.submission === h);
    if (m) return setResult(`✓ Matches the delivery for "${m.title}".`);
    setResult(
      docKey.key
        ? "✗ No match. This escrow's documents are encrypted, so the fingerprint is of the encrypted text, not of what you read. Paste the encrypted text (starting trvenc1.), or rely on the check shown with each document above."
        : "✗ No match. The text must be exactly the same, including spaces and line breaks.",
    );
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-medium">Verify documents</h2>
      <p className="text-sm text-slate-600">
        Paste the agreement text or a delivery link to check it against the fingerprints stored on-chain.
      </p>
      {saved && (
        <details className="text-sm">
          <summary className="cursor-pointer text-emerald-700">Show terms saved in this browser</summary>
          <p className="mt-2 whitespace-pre-wrap rounded-md bg-slate-50 p-2 text-slate-700">{saved}</p>
        </details>
      )}
      <Textarea value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} rows={3} placeholder="Paste text or link…" />
      <Button variant="secondary" onClick={check} disabled={!text}>
        Check
      </Button>
      {result && <p className={`text-sm ${result.startsWith("✓") ? "text-emerald-700" : "text-rose-700"}`}>{result}</p>}
      <p className="break-all text-xs text-slate-400">Terms fingerprint: {escrow.termsHash}</p>
    </Card>
  );
}

const eventLabel: Record<string, string> = {
  escrow_created: "Agreement created",
  escrow_funded: "Escrow funded",
  milestone_submitted: "Delivery submitted",
  submission_rejected: "Changes requested",
  milestone_auto_approved: "Auto-approved after the review period",
  milestone_released: "Payment released",
  milestone_refunded: "Milestone refunded",
  dispute_raised: "Dispute raised",
  dispute_resolved: "Dispute settled",
  escrow_completed: "Escrow completed",
  escrow_cancelled: "Escrow cancelled",
  admin_proposed: "Admin handover proposed",
  admin_changed: "Admin changed",
};

function History({ events, failed, symbol, format }: { events: EscrowEvent[] | null; failed: boolean; symbol: string; format: (n: bigint) => string }) {
  return (
    <Card>
      <h2 className="font-medium">On-chain history</h2>
      {events === null ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Reading contract events…
        </p>
      ) : failed ? (
        <p role="alert" className="mt-3 text-sm text-rose-700">
          Couldn&apos;t read the contract events just now, so this history may be missing. The balances above are still current. Reload the page to try again.
        </p>
      ) : events.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">
          No recent events. Stellar RPC keeps about 7 days of history. The balances above are always current.
        </p>
      ) : (
        <ol className="mt-3 space-y-3 border-l border-slate-200 pl-4">
          {events.map((e) => {
            const d = e.data as { milestone?: number; amount?: bigint; total_amount?: bigint; to_freelancer?: bigint; to_client?: bigint; refunded?: bigint };
            const amount = d.amount ?? d.total_amount ?? d.refunded;
            return (
              <li key={e.id} className="relative">
                <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full bg-emerald-500 ring-4 ring-white" />
                <p className="text-sm">
                  <span className="font-medium">{eventLabel[e.type] ?? e.type}</span>
                  {d.milestone !== undefined && <span className="text-slate-500"> · milestone {d.milestone + 1}</span>}
                  {amount !== undefined && (
                    <span className="tabular-nums text-slate-700"> · {format(amount)} {symbol}</span>
                  )}
                  {d.to_freelancer !== undefined && (
                    <span className="tabular-nums text-slate-700">
                      {" "}· {format(d.to_freelancer)} to freelancer, {format(d.to_client!)} to client
                    </span>
                  )}
                </p>
                <p className="text-xs text-slate-500">
                  {e.at.toLocaleString()} ·{" "}
                  <a href={`${NETWORK.explorerUrl}/tx/${e.txHash}`} target="_blank" rel="noreferrer" className="hover:underline">
                    tx {e.txHash.slice(0, 10)}… ↗
                  </a>
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

function Amount({ label, value, symbol }: { label: string; value: string; symbol: string }) {
  return (
    <div>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-lg font-semibold tabular-nums">
        {value} <span className="text-xs font-medium text-slate-500">{symbol}</span>
      </p>
    </div>
  );
}

function Party({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-slate-500">{label}</p>
      <Address value={value} />
    </div>
  );
}

function TermsCard({
  escrow,
  role,
  documents,
  state,
  error,
  onLoad,
}: {
  escrow: EscrowView;
  role: Role;
  documents: EscrowDocuments | null;
  state: DocsState;
  error: string | null;
  onLoad: () => void;
}) {
  const { docs } = useWallet();
  const docKey = useDocKeyContext();
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  // Only mounted client-side after the escrow loads, so localStorage is available.
  const [local] = useState<string | null>(() =>
    typeof window === "undefined" ? null : localStorage.getItem(termsKey(escrow.id)),
  );

  const confirm = useConfirm();
  async function deleteMine() {
    if (!docs) return;
    const ok = await confirm({
      title: "Delete what you uploaded?",
      message:
        "This removes the terms and delivery text you saved on the document service for this escrow. The on-chain fingerprints stay, and you can upload the same text again if you still have it. Other people's documents are not touched.",
      confirmLabel: "Delete my uploads",
      cancelLabel: "Keep them",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const n = await docs.deleteMyDocuments(escrow.id);
      toast({ kind: "success", message: n === 0 ? "You hadn't uploaded anything here." : `Deleted ${n} ${n === 1 ? "document" : "documents"} from the service.` });
      onLoad();
    } catch (e) {
      toast({ kind: "error", message: errorText(e) });
    }
  }

  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);

  async function upload(text: string | null = local) {
    if (!docs || !text) return;
    setUploading(true);
    try {
      await docs.uploadTerms(escrow.id, text);
      localStorage.removeItem(termsKey(escrow.id)); // confirmed by the service, so the local copy is not needed
      toast({ kind: "success", message: "Terms saved for the other parties." });
      setPasting(false);
      onLoad();
    } catch (e) {
      toast({ kind: "error", message: errorText(e) });
    } finally {
      setUploading(false);
    }
  }

  // The text we can offer for download: what the service returned, else this browser's own copy.
  const saveable = (state === "idle" && documents?.terms?.content) || local;

  // Any party can restore the text, because only text matching the on-chain fingerprint is accepted.
  async function sharePasted() {
    if ((await sha256(pasted)).toString("hex") !== escrow.termsHash) {
      setPasteError("That text doesn't match the fingerprint on-chain. It must be exactly the same, including spaces and line breaks.");
      return;
    }
    setPasteError(null);
    await upload(pasted);
  }

  return (
    <Card className="space-y-2">
      <h2 className="font-medium">Agreement terms</h2>
      {state === "needs-signin" && <p className="text-sm text-slate-500">Sign in above to read the terms.</p>}
      {state === "loading" && (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Loading…
        </p>
      )}
      {state === "error" && (
        <p className="text-sm text-rose-700">
          Couldn&apos;t reach the document service: {error}{" "}
          <button className="underline" onClick={onLoad}>
            Try again
          </button>
        </p>
      )}
      {state === "idle" && documents?.terms && (
        <DocContent content={documents.terms.content} onChain={escrow.termsHash} docKey={docKey.key} kind="terms" onNeedKey={docKey.setKey} />
      )}
      {docKey.key && role !== "viewer" && (
        <div className="space-y-1 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
          <p className="font-medium text-slate-800">🔒 This escrow&apos;s documents are encrypted</p>
          <p className="text-xs text-slate-600">
            {role === "client"
              ? "Send this link to the freelancer, and to any arbiter or approver. It carries the key, which never goes to the document service. Anyone with it can read the terms and deliveries."
              : "This browser holds the key. Anyone you give this link to can read the terms and deliveries."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              readOnly
              aria-label="Link with the document key"
              value={shareLink(window.location.origin, escrow.id, docKey.key)}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
            />
            <Button
              variant="secondary"
              onClick={() =>
                navigator.clipboard
                  .writeText(shareLink(window.location.origin, escrow.id, docKey.key!))
                  .then(() => toast({ kind: "success", message: "Link copied. Send it only to people who should read this escrow." }))
                  .catch(() => toast({ kind: "error", message: "Couldn't copy. Select the link and copy it by hand." }))
              }
            >
              Copy link
            </Button>
          </div>
        </div>
      )}
      {saveable && (
        <Button variant="secondary" onClick={() => downloadText(termsFilename(escrow.id, escrow.termsHash), saveable)}>
          {isEncrypted(saveable) ? "Download a copy of the encrypted terms" : "Download a copy of the terms"}
        </Button>
      )}
      {state === "idle" && (
        <button type="button" onClick={deleteMine} className="text-xs text-slate-500 underline hover:text-slate-800">
          Delete what I uploaded to the service
        </button>
      )}
      <p className="text-xs text-slate-500">
        Only the fingerprint of these terms is on-chain. The text is kept by the document service. This browser keeps a copy only until the
        service has confirmed it. If the service ever loses it, anyone who kept a copy can restore it with &ldquo;I have the original
        text&rdquo;, and it is accepted only if it matches the fingerprint. Keep a download somewhere safe.
      </p>
      {state === "idle" && documents && !documents.terms && (
        <>
          <p className="text-sm text-slate-600">
            {role === "client"
              ? "The written terms haven't been saved for the other parties yet."
              : "The client hasn't shared the written terms yet. Only their fingerprint is on-chain."}
          </p>
          {role === "client" && local && (
            <Button variant="secondary" loading={uploading} onClick={() => upload()}>
              Save terms for the freelancer
            </Button>
          )}
          {!(role === "client" && local) && (role === "client" || role === "freelancer" || role === "arbiter") && (
            <>
              {!pasting ? (
                <Button variant="secondary" onClick={() => setPasting(true)}>
                  I have the original text
                </Button>
              ) : (
                <div className="space-y-2">
                  <Textarea
                    value={pasted}
                    onChange={(e) => setPasted(e.target.value)}
                    rows={5}
                    placeholder="Paste the agreement text exactly as written"
                    aria-invalid={!!pasteError}
                  />
                  {pasteError && <p role="alert" className="text-xs text-rose-600">{pasteError}</p>}
                  <Button variant="secondary" loading={uploading} disabled={!pasted} onClick={sharePasted}>
                    Check and save for everyone
                  </Button>
                </div>
              )}
              <p className="text-xs text-slate-500">
                Only text that matches the on-chain fingerprint is accepted, so pasting it can&apos;t change the terms.
              </p>
            </>
          )}
        </>
      )}
    </Card>
  );
}

/** The one place to sign in to the document service. Terms and deliveries below point here. */
function SignInBanner({ state, hasDocuments, onSignIn }: { state: DocsState; hasDocuments: boolean; onSignIn: () => void }) {
  const mode = signInBanner(state, hasDocuments);
  if (!mode) return null;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 border-emerald-200 bg-emerald-50">
      <div className="min-w-0 flex-1 basis-60">
        <h2 className="font-medium text-slate-900">Sign in to read the private documents</h2>
        <p className="mt-0.5 text-sm text-slate-600">
          The agreement terms and deliveries are only visible to the people in this escrow. Signing in is a free signature, not a payment.
        </p>
      </div>
      {mode === "signin" ? (
        <Button onClick={onSignIn}>Sign in to view documents</Button>
      ) : (
        <p className="flex items-center gap-2 text-sm text-slate-600" role="status">
          <Spinner /> Signing in…
        </p>
      )}
    </Card>
  );
}

function Deliveries({
  escrow,
  m,
  role,
  documents,
  onUploaded,
}: {
  escrow: EscrowView;
  m: MilestoneView;
  role: Role;
  documents: EscrowDocuments | null;
  onUploaded: () => void;
}) {
  const { docs } = useWallet();
  const docKey = useDocKeyContext();
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  const member = role !== "viewer";
  const all = (documents?.deliveries ?? []).filter((d) => d.milestone === m.index);
  // Decide which one is current from the chain, not from the service's `current` flag.
  const current = all.find((d) => d.hash === m.submission);
  const earlier = all.filter((d) => d !== current).reverse();

  async function retry() {
    const local = localStorage.getItem(deliveryKey(escrow.id, m.index));
    if (!docs || !local) return;
    setUploading(true);
    try {
      await docs.uploadDelivery(escrow.id, m.index, local);
      localStorage.removeItem(deliveryKey(escrow.id, m.index)); // confirmed by the service
      toast({ kind: "success", message: "Delivery saved for the client." });
      onUploaded();
    } catch (e) {
      toast({ kind: "error", message: errorText(e) });
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg bg-slate-50 p-3">
      <p className="text-xs font-medium text-slate-500">Delivery</p>
      {current ? (
        <DocContent content={current.content} onChain={m.submission ?? null} docKey={docKey.key} kind="delivery" onNeedKey={docKey.setKey} />
      ) : member && documents ? (
        <div className="space-y-1">
          <p className="text-sm text-slate-600">
            {role === "freelancer"
              ? "The delivery text hasn't been saved for the client yet."
              : "The freelancer hasn't shared the delivery text yet."}
          </p>
          {role === "freelancer" && typeof window !== "undefined" && localStorage.getItem(deliveryKey(escrow.id, m.index)) && (
            <Button variant="secondary" loading={uploading} onClick={retry}>
              Save delivery for the client
            </Button>
          )}
        </div>
      ) : (
        <p className="text-xs text-slate-500">
          {member ? "Sign in above to view the delivery." : "Private to the parties."}
        </p>
      )}
      <p className="break-all text-xs text-slate-400">
        Fingerprint: <span className="font-mono">{m.submission}</span>
      </p>
      {earlier.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-600">Earlier submissions ({earlier.length})</summary>
          <div className="mt-2 space-y-3">
            {earlier.map((d) => (
              <DocContent key={d.hash} content={d.content} onChain={null} docKey={docKey.key} kind="delivery" onNeedKey={docKey.setKey} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
