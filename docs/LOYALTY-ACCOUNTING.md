# Loyalty Accounting Method

Generic method documentation. All numbers in this document are synthetic examples. They do not describe any real studio, customer, or account.

## Purpose

Describe a repeatable way to account for loyalty points, class credits, and referral rewards so balances can be audited and reproduced from source events.

## Principles

- Record events, not only balances. A balance is a derived total.
- Use append-only ledger entries. Corrections are new entries that reference the original entry.
- Separate earned, redeemed, expired, and adjusted amounts.
- Use integer minor units for money and integer points for loyalty balances.
- Give every entry an idempotency key so retries do not double count.
- Store the rule version used for each calculation.

## Synthetic example

| Event | Points change | Running balance |
| --- | ---: | ---: |
| Synthetic signup bonus | +100 | 100 |
| Synthetic class booking | +20 | 120 |
| Synthetic reward redemption | -50 | 70 |
| Synthetic expiry adjustment | -10 | 60 |

Synthetic money example: a 2000 cent credit applied to a 5000 cent synthetic order leaves 3000 cents due before tax and fees. Tax and fee handling depends on local rules and the payment provider.

## Ledger fields

- `entry_id`: synthetic unique identifier
- `account_ref`: opaque reference, never a name or email in examples
- `event_type`: earn, redeem, expire, adjust, or reverse
- `points_delta`: signed integer
- `rule_version`: string such as `loyalty-v1`
- `created_at`: timestamp
- `source_ref`: opaque reference to the originating event
- `idempotency_key`: unique key for safe retries

## Reconciliation checks

1. Sum of ledger deltas equals the stored balance.
2. No redemption makes a balance negative unless the product explicitly allows it.
3. Expired points have a matching expiry entry.
4. Reversals reference an existing entry and do not exceed its amount.
5. Reports group by rule version when rules change over time.

## Security review checklist

- [ ] Ledger writes require authenticated server-side authorization.
- [ ] Clients cannot set balances, points deltas, or rule versions directly.
- [ ] Idempotency keys are enforced with a unique constraint.
- [ ] Adjustment entries require a reason code and an actor reference.
- [ ] Logs exclude names, emails, payment details, and free-text notes.
- [ ] Tests cover retry, reversal, expiry, and negative-balance cases.
- [ ] Example data is synthetic and labeled as synthetic.
