"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { StrKey } from "@stellar/stellar-sdk";
import { toBaseUnits, fromBaseUnits } from "@trevlora/sdk";
import { useWallet } from "@/lib/wallet";
import { TOKENS, termsKey } from "@/lib/config";
import { useAction } from "@/lib/use-action";
import { errorText, useToast } from "@/components/toast";
import { Button, Card, Field, Input, Select, Textarea } from "@/components/ui";

interface MilestoneDraft {
  title: string;
  amount: string;
  deadline: string;
}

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
  const { run, pending } = useAction();

  const [freelancer, setFreelancer] = useState("");
  const [token, setToken] = useState(TOKENS[1].id);
  const [arbiter, setArbiter] = useState("");
  const [terms, setTerms] = useState("");
  const [reviewDays, setReviewDays] = useState("14");
  const [milestones, setMilestones] = useState<MilestoneDraft[]>([
    { title: "Website design", amount: "100", deadline: "" },
    { title: "Frontend development", amount: "200", deadline: "" },
    { title: "Final delivery", amount: "200", deadline: "" },
  ]);
  const [touched, setTouched] = useState(false);

  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    if (!StrKey.isValidEd25519PublicKey(freelancer.trim())) e.freelancer = "Enter the freelancer's Stellar address (G…).";
    else if (freelancer.trim() === address) e.freelancer = "The freelancer must be a different account from yours.";
    if (arbiter.trim()) {
      if (!StrKey.isValidEd25519PublicKey(arbiter.trim())) e.arbiter = "Enter a valid Stellar address, or leave empty.";
      else if ([address, freelancer.trim()].includes(arbiter.trim())) e.arbiter = "The arbiter must be a third party.";
    }
    if (!terms.trim()) e.terms = "Describe the agreement. Only its fingerprint (hash) is stored on-chain.";
    if (milestones.length === 0) e.milestones = "Add at least one milestone.";
    const today = new Date().toISOString().slice(0, 10);
    milestones.forEach((m, i) => {
      if (!m.title.trim()) e[`m${i}title`] = "Required";
      try {
        if (toBaseUnits(m.amount || "x") <= 0n) throw new Error();
      } catch {
        e[`m${i}amount`] = "Enter an amount above 0";
      }
      if (m.deadline && m.deadline <= today) e[`m${i}deadline`] = "Must be in the future";
    });
    return e;
  }, [freelancer, arbiter, terms, milestones, address]);

  const total = useMemo(() => {
    let sum = 0n;
    for (const m of milestones) {
      try {
        sum += toBaseUnits(m.amount);
      } catch {}
    }
    return fromBaseUnits(sum);
  }, [milestones]);

  const symbol = TOKENS.find((t) => t.id === token)?.symbol ?? "";
  const valid = Object.keys(errors).length === 0;
  const show = (k: string) => (touched ? errors[k] : undefined);

  function update(i: number, patch: Partial<MilestoneDraft>) {
    setMilestones((ms) => ms.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    const created = await run("create", "Escrow created. Fund it to start the work.", () =>
      trevlora.createEscrow({
        freelancer: freelancer.trim(),
        token,
        arbiter: arbiter.trim() || undefined,
        reviewPeriod: Number(reviewDays) * 86_400,
        terms,
        milestones: milestones.map((m) => ({
          title: m.title.trim(),
          amount: m.amount,
          // End of the chosen day, local time.
          deadline: m.deadline ? new Date(`${m.deadline}T23:59:59`) : undefined,
        })),
      }),
    );
    if (created) {
      const id = created.value;
      // Keep a local copy first, so the upload can be retried from the escrow page.
      localStorage.setItem(termsKey(id), terms);
      try {
        await docs?.uploadTerms(id, terms);
      } catch (e) {
        toast({ kind: "error", message: `Escrow created, but the terms weren't saved for the freelancer (${errorText(e)}). You can retry on the escrow page.` });
      }
      router.push(`/escrows/${id}`);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-6" noValidate>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New escrow</h1>
        <p className="text-sm text-slate-600">
          You are the client. Creating the escrow records the agreement on-chain and asks your wallet to sign in to the document service once. Nothing is charged until you fund it.
        </p>
      </div>

      <Card className="space-y-4">
        <h2 className="font-medium">Parties</h2>
        <Field label="Freelancer address" error={show("freelancer")} hint="The account that will receive payment.">
          <Input value={freelancer} onChange={(e) => setFreelancer(e.target.value)} placeholder="G…" className="font-mono" />
        </Field>
        <Field
          label="Arbiter (optional)"
          error={show("arbiter")}
          hint="A neutral third party you both trust. Only an arbiter can split a disputed milestone. Without one, a dispute is settled when either side concedes."
        >
          <Input value={arbiter} onChange={(e) => setArbiter(e.target.value)} placeholder="G… (leave empty for none)" className="font-mono" />
        </Field>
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
        <Field
          label="Terms of the work"
          error={show("terms")}
          hint="Scope, acceptance criteria, revisions. Only a SHA-256 fingerprint goes on-chain. The full text is stored privately where only you, the freelancer and any arbiter can read it, and each of you can check it against the fingerprint."
        >
          <Textarea value={terms} onChange={(e) => setTerms(e.target.value)} rows={5} placeholder="Build a 5-page marketing website…" />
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
        <ol className="space-y-3">
          {milestones.map((m, i) => (
            <li key={i} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[1fr_8rem_10rem_auto] sm:items-start">
              <Field label={`${i + 1}. Title`} error={show(`m${i}title`)}>
                <Input value={m.title} onChange={(e) => update(i, { title: e.target.value })} />
              </Field>
              <Field label={`Amount (${symbol})`} error={show(`m${i}amount`)}>
                <Input value={m.amount} onChange={(e) => update(i, { amount: e.target.value })} inputMode="decimal" className="tabular-nums" />
              </Field>
              <Field label="Deadline" error={show(`m${i}deadline`)}>
                <Input type="date" value={m.deadline} onChange={(e) => update(i, { deadline: e.target.value })} />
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
            disabled={milestones.length >= 20}
            onClick={() => setMilestones((ms) => [...ms, emptyMilestone()])}
          >
            Add milestone
          </Button>
          <p className="text-xs text-slate-500">
            Deadlines are optional. If one passes and nothing was delivered, you can reclaim that milestone.
          </p>
        </div>
      </Card>

      <div className="flex items-center justify-end gap-3">
        {touched && !valid && <p className="text-sm text-rose-600">Fix the highlighted fields.</p>}
        <Button type="submit" loading={pending === "create"} className="px-5">
          Create escrow
        </Button>
      </div>
    </form>
  );
}
