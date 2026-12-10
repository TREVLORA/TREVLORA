"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { draftTotal, lacksExit, MAX_APPROVERS, MAX_MILESTONES, parseApprovers, validateEscrowDraft, type MilestoneDraft } from "@/lib/escrow-form";
import { encryptDocument, generateDocumentKey } from "@trevlora/sdk";
import { saveDocKey } from "@/lib/doc-keys";
import { useWallet } from "@/lib/wallet";
import { TOKENS, termsKey } from "@/lib/config";
import { useAction } from "@/lib/use-action";
import { recipientProblemText, useRecipientCheck } from "@/lib/use-recipient";
import { errorText, useToast } from "@/components/toast";
import { Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { UnconfirmedNotice } from "@/components/unconfirmed";

const emptyMilestone = (): MilestoneDraft => ({ title: "", amount: "", deadline: "" });

export default function NewEscrowPage() {
  const { address, connect } = useWallet();
  if (!address) {
    return (
      <Card className="mx-auto max-w-lg py-10 text-center">
        <h1 className="text-lg font-semibold">Connect your wallet</h1>
        <p className="mt-1 text-sm text-slate-600">You create an escrow as the client, so your wallet signs the agreement.</p>
        <Button className="mt-4" onClick={() => connect()}>
          Connect wallet
        </Button>
      </Card>
    );
  }
  // Mounted only in the browser once a wallet is connected.
  return <NewEscrowForm address={address} />;
}

function NewEscrowForm({ address }: { address: string }) {
  const router = useRouter();
  const { trevlora, docs } = useWallet();
  const toast = useToast();
  const { run, unconfirmed, recheck, dismissUnconfirmed } = useAction();
  const formRef = useRef<HTMLFormElement>(null);
  // Covers the whole submit: creating on-chain AND saving the terms, which waits for a second wallet signature.
  const [submitting, setSubmitting] = useState(false);
  // Bumped on each failed attempt, so the first invalid field can be brought into view.
  const [attempt, setAttempt] = useState(0);

  const [freelancer, setFreelancer] = useState("");
  const [token, setToken] = useState(TOKENS[1].id);
  const [arbiter, setArbiter] = useState("");
  const [encrypt, setEncrypt] = useState(false);
  // What was actually sent for this escrow: the text that is stored (encrypted or not) and its key. Kept so a retry reuses it.
  const prepared = useRef<{ stored: string; key: string | null } | null>(null);
  const [approvers, setApprovers] = useState("");
  const [threshold, setThreshold] = useState("2");
  // Set once the escrow exists on-chain, so a failed approvers step is retried without creating a second escrow.
  const [createdId, setCreatedId] = useState<bigint | null>(null);
  const [terms, setTerms] = useState("");
  const [reviewDays, setReviewDays] = useState("14");
  const [milestones, setMilestones] = useState<MilestoneDraft[]>([
    { title: "Website design", amount: "100", deadline: "" },
    { title: "Frontend development", amount: "200", deadline: "" },
    { title: "Final delivery", amount: "200", deadline: "" },
  ]);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (attempt === 0) return;
    const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    first?.scrollIntoView({ block: "center" });
    first?.focus({ preventScroll: true });
  }, [attempt]);

  const errors = useMemo(
    () =>
      validateEscrowDraft(
        { client: address, freelancer, arbiter, approvers, threshold, encrypt, terms, milestones },
        new Date().toISOString().slice(0, 10),
      ),
    [freelancer, arbiter, approvers, threshold, encrypt, terms, milestones, address],
  );
  const total = useMemo(() => draftTotal(milestones), [milestones]);
  const approverList = useMemo(() => parseApprovers(approvers), [approvers]);

  const symbol = TOKENS.find((t) => t.id === token)?.symbol ?? "";
  // A freelancer who can't receive the token would be stuck unpaid after the client had funded.
  const recipientWarning = recipientProblemText(useRecipientCheck(freelancer.trim(), token, 500), symbol);
  const valid = Object.keys(errors).length === 0;
  const show = (k: string) => (touched ? errors[k] : undefined);

  function update(i: number, patch: Partial<MilestoneDraft>) {
    setMilestones((ms) => ms.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  }

  /** After the escrow exists on-chain: keep the terms, store them for the other parties, and open it. */
  async function finish(id: bigint) {
    const { stored, key } = prepared.current ?? { stored: terms, key: null };
    // The key exists only here until it is saved. Without it nobody could read the terms, so save it first.
    if (key && !saveDocKey(id, key)) {
      toast({ kind: "error", message: "Your browser wouldn't save the escrow's document key. Copy it from the escrow page right away, or the encrypted terms can't be read later." });
    }
    // Keep a local copy first, so the upload can be retried from the escrow page.
    localStorage.setItem(termsKey(id), stored);
    try {
      await docs?.uploadTerms(id, stored);
      // The service now holds it (it only accepts text matching the fingerprint), so don't keep a second copy here.
      if (docs) localStorage.removeItem(termsKey(id));
    } catch (e) {
      toast({ kind: "error", message: `Escrow created, but the terms weren't saved for the freelancer (${errorText(e)}). You can retry on the escrow page.` });
    }
    router.push(`/escrows/${id}`);
  }

  /**
   * The escrow exists. Record its extra approvers (a second signature, before anything is funded),
   * then store the terms and open it. If the approvers can't be saved the person stays here and can
   * try again, because funding an escrow whose approvers are missing would pay on the client's word alone.
   */
  async function afterCreate(id: bigint): Promise<boolean> {
    setCreatedId(id);
    if (approverList.length) {
      const saved = await run("approvers", "Approvers saved.", () => trevlora.setApprovers(id, approverList, Number(threshold)));
      if (!saved) {
        toast({ kind: "error", message: `Escrow #${id} was created, but its approvers weren't saved. Press the button again to retry. Don't fund it until they are.` });
        return false;
      }
    }
    await finish(id);
    return true;
  }

  /** The earlier attempt turned out to have gone through, so carry on with the escrow it created. */
  async function recover() {
    const done = await recheck();
    if (typeof done?.value !== "bigint") return;
    setSubmitting(true);
    if (!(await afterCreate(done.value))) setSubmitting(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return; // a second tap must not create a second escrow
    setTouched(true);
    if (!valid) {
      setAttempt((a) => a + 1);
      return;
    }
    setSubmitting(true);
    let leaving = false;
    try {
      if (createdId !== null) {
        leaving = await afterCreate(createdId);
        return;
      }
      // Prepared fresh for every attempt, so edits are never ignored. Once the escrow exists the earlier
      // preparation stays, because its fingerprint is what the escrow was made from.
      {
        const key = encrypt ? generateDocumentKey() : null;
        prepared.current = { stored: key ? await encryptDocument(key, "terms", terms) : terms, key };
      }
      const created = await run("create", "Escrow created. Fund it to start the work.", () =>
        trevlora.createEscrow({
          freelancer: freelancer.trim(),
          token,
          arbiter: arbiter.trim() || undefined,
          reviewPeriod: Number(reviewDays) * 86_400,
          terms: prepared.current!.stored,
          milestones: milestones.map((m) => ({
            title: m.title.trim(),
            amount: m.amount,
            // End of the chosen day, local time.
            deadline: m.deadline ? new Date(`${m.deadline}T23:59:59`) : undefined,
          })),
        }),
      );
      if (created) leaving = await afterCreate(created.value);
    } finally {
      // Stay busy while navigating away, so the button doesn't flash back to ready.
      if (!leaving) setSubmitting(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} className="mx-auto max-w-3xl space-y-6" noValidate>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New escrow</h1>
        <p className="text-sm text-slate-600">
          You are the client. Creating the escrow records the agreement on-chain and asks your wallet to sign in to the document service once. Nothing is charged until you fund it.
        </p>
      </div>

      <Card className="space-y-4">
        <h2 className="font-medium">Parties</h2>
        <Field label="Freelancer address" error={show("freelancer")} hint="The account that will receive payment.">
          <Input value={freelancer} onChange={(e) => setFreelancer(e.target.value)} placeholder="G…" className="font-mono" aria-invalid={!!show("freelancer")} />
        </Field>
        {recipientWarning && (
          <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <strong>Check before you continue.</strong> {recipientWarning} If you fund this escrow now, the freelancer could deliver and
            you would be unable to pay until they fix it.
          </p>
        )}
        <Field
          label="Arbiter (optional)"
          error={show("arbiter")}
          hint="A neutral third party you both trust. Only an arbiter can split a disputed milestone. Without one, a dispute is settled when either side concedes."
        >
          <Input value={arbiter} onChange={(e) => setArbiter(e.target.value)} placeholder="G… (leave empty for none)" className="font-mono" aria-invalid={!!show("arbiter")} />
        </Field>
        <Field
          label="Extra approvers (optional)"
          error={show("approvers")}
          hint={`Other people on your side, for example a finance lead, whose approval a payment can need. One address per line, up to ${MAX_APPROVERS}. They can read the terms and deliveries and approve, but they can't reject, dispute or move money anywhere else. The freelancer sees them before you fund, and can walk away.`}
        >
          <Textarea aria-label="Extra approvers" rows={2} value={approvers} onChange={(e) => setApprovers(e.target.value)} placeholder="G… (leave empty for just you)" className="font-mono" aria-invalid={!!show("approvers")} />
        </Field>
        {approverList.length > 0 && (
          <Field
            label="Approvals needed to pay a milestone"
            error={show("threshold")}
            hint={
              Number(threshold) <= 1
                ? "Any one of you, the client or an approver, can pay a milestone alone."
                : `Your approval counts as one. A milestone is paid once ${threshold} of the ${approverList.length + 1} of you have approved. If the freelancer's review period ends first, they can still claim payment.`
            }
          >
            <Select value={threshold} onChange={(e) => setThreshold(e.target.value)} aria-invalid={!!show("threshold")}>
              {Array.from({ length: approverList.length + 1 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={String(n)}>
                  {n === 1 ? "1 (any one of us)" : n === approverList.length + 1 ? `${n} (all of us)` : String(n)}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </Card>

      <Card className="space-y-4">
        <h2 className="font-medium">Agreement</h2>
        <Field label="Payment token" hint={TOKENS.find((t) => t.id === token)?.note}>
          <Select value={token} onChange={(e) => setToken(e.target.value)}>
            {TOKENS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.symbol}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Review period"
          hint={
            reviewDays === "0"
              ? "Off: the freelancer is only paid when you approve. If you stop responding, funds stay locked until a dispute is settled."
              : `You have ${reviewDays} days to review each delivery. If you neither approve, request changes nor dispute within that time, the freelancer can claim payment. Resubmitting restarts the clock.`
          }
        >
          <Select value={reviewDays} onChange={(e) => setReviewDays(e.target.value)}>
            <option value="0">Off (I approve manually)</option>
            <option value="3">3 days</option>
            <option value="7">7 days</option>
            <option value="14">14 days (recommended)</option>
            <option value="30">30 days</option>
          </Select>
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={encrypt} disabled={createdId !== null} onChange={(e) => setEncrypt(e.target.checked)} className="mt-1" />
          <span>
            <strong>Encrypt the terms and deliveries end to end.</strong>{" "}
            <span className="text-slate-600">
              They are encrypted in your browser, so the document service only ever holds scrambled text. You get a link that carries the key and send it to the freelancer, and to any arbiter or approver. Anyone with the key can read everything in this escrow, and if the key is lost the documents can&apos;t be recovered. Your own copy lives in this browser, so keep the link somewhere safe.
            </span>
          </span>
        </label>
        <Field
          label="Terms of the work"
          error={show("terms")}
          hint="Scope, acceptance criteria, revisions. Only a SHA-256 fingerprint goes on-chain. The full text is stored privately where only you, the freelancer, any arbiter and any extra approvers can read it, and each of you can check it against the fingerprint."
        >
          <Textarea aria-label="Terms of the work" value={terms} onChange={(e) => setTerms(e.target.value)} rows={5} placeholder="Build a 5-page marketing website…" aria-invalid={!!show("terms")} />
        </Field>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-medium">Milestones</h2>
          <p className="text-sm text-slate-600">
            Total <span className="font-semibold tabular-nums text-slate-900">{total}</span> {symbol}
          </p>
        </div>
        {show("milestones") && <p className="text-xs text-rose-600">{errors.milestones}</p>}
        {lacksExit({ arbiter, milestones }) && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <strong>No deadline and no arbiter.</strong> If the freelancer goes quiet after you fund this escrow, nothing lets you
            replace them or take the money back on your own. A deadline on a milestone lets you claim a refund if nothing is ever submitted; an arbiter can settle a dispute. Consider adding one.
          </p>
        )}
        <ol className="space-y-3">
          {milestones.map((m, i) => (
            <li key={i} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[1fr_8rem_10rem_auto] sm:items-start">
              <Field label={`${i + 1}. Title`} error={show(`m${i}title`)}>
                <Input value={m.title} onChange={(e) => update(i, { title: e.target.value })} aria-invalid={!!show(`m${i}title`)} />
              </Field>
              <Field label={`Amount (${symbol})`} error={show(`m${i}amount`)}>
                <Input value={m.amount} onChange={(e) => update(i, { amount: e.target.value })} inputMode="decimal" className="tabular-nums" aria-invalid={!!show(`m${i}amount`)} />
              </Field>
              <Field label="Deadline" error={show(`m${i}deadline`)}>
                <Input type="date" value={m.deadline} onChange={(e) => update(i, { deadline: e.target.value })} aria-invalid={!!show(`m${i}deadline`)} />
              </Field>
              <Button
                type="button"
                variant="ghost"
                className="sm:mt-6"
                onClick={() => setMilestones((ms) => ms.filter((_, j) => j !== i))}
                aria-label={`Remove milestone ${i + 1}`}
              >
                Remove
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={milestones.length >= MAX_MILESTONES}
            onClick={() => setMilestones((ms) => [...ms, emptyMilestone()])}
          >
            Add milestone
          </Button>
          <p className="text-xs text-slate-500">
            Deadlines are optional. If one passes and nothing was delivered, you can reclaim that milestone.
          </p>
        </div>
      </Card>

      {createdId !== null && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Escrow #{createdId.toString()} already exists on-chain with the details you entered. Changing the other fields now won&apos;t change it. Press the button to save the approvers and continue. Don&apos;t fund it until that is done.
        </p>
      )}
      {unconfirmed && <UnconfirmedNotice unconfirmed={unconfirmed} onRecheck={recover} onDismiss={dismissUnconfirmed} />}

      <div className="flex flex-wrap items-center justify-end gap-3">
        {touched && !valid && <p className="text-sm text-rose-600">Fix the highlighted fields.</p>}
        <Button type="submit" loading={submitting} className="w-full px-5 sm:w-auto">
          Create escrow
        </Button>
      </div>
    </form>
  );
}
