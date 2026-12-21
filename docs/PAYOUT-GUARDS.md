# Payout Guards Method

Generic method documentation. All numbers in this document are synthetic examples. They do not describe any real studio, customer, payout, or account.

## Purpose

Describe guardrails for calculating and releasing payouts so a payout can be reviewed, reproduced, and stopped before money moves when inputs look wrong.

## Guard layers

1. Input validation: amounts are non-negative integers in minor units, currency is explicit, and recipient references are opaque identifiers.
2. Calculation freeze: once review starts, the input snapshot and rule version are fixed for that payout run.
3. Threshold review: payouts above a configured synthetic threshold, for example 100000 cents, require a second reviewer.
4. Change control: payout destination changes require re-verification and a cooling-off period defined by policy.
5. Release control: release is a separate step from calculation and requires its own authorization check.
6. Reconciliation: provider confirmations are matched back to the payout run before the run is marked complete.

## Synthetic example

| Item | Synthetic amount in cents |
| --- | ---: |
| Gross synthetic sales | 120000 |
| Synthetic refunds | -5000 |
| Synthetic platform fee | -6000 |
| Synthetic payout total | 109000 |

This example shows arithmetic only. It is not a fee schedule, tax treatment, or payout promise.

## Failure handling

- If totals do not reconcile, hold the run and record the mismatch.
- If a provider response is unknown, do not retry blindly. Check provider status first using the idempotency key.
- If a destination changed recently, hold release until policy checks pass.
- Record holds and releases as append-only events with reason codes.

## Security review checklist

- [ ] Payout destination fields are writable only through a verified server-side flow.
- [ ] Ordinary profile updates cannot change payout destinations.
- [ ] Database permissions deny direct client writes to payout tables and columns.
- [ ] Row-level policies are tested with synthetic accounts for owner, non-owner, and anonymous access.
- [ ] Sensitive columns have explicit grants reviewed in migrations.
- [ ] Calculation, approval, and release require separate permission checks.
- [ ] Audit logs record actor, action, reason code, and run reference without payment details.
- [ ] Alerts fire on destination changes, threshold breaches, and reconciliation mismatches.
- [ ] Tests cover duplicate release attempts, stale snapshots, and unknown provider responses.
- [ ] Example data is synthetic and labeled as synthetic.
