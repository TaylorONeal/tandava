# Offer Experiments Method

Generic method documentation. All numbers in this document are synthetic examples. They do not describe any real studio, customer, campaign, or result.

## Purpose

Describe a simple method for testing offers, such as intro pricing or class-pack bundles, without overstating what small samples can prove.

## Method

1. State one hypothesis before launch.
2. Define the primary metric, guardrail metrics, start date, and stop rule in advance.
3. Assign eligible synthetic accounts to variants with a stable hash so an account stays in one variant.
4. Keep prices, eligibility, and copy versioned for the full run.
5. Report sample size and uncertainty with every result.
6. Decide using the pre-set rule, not by picking the most flattering metric afterward.

## Synthetic example

| Variant | Synthetic eligible accounts | Synthetic conversions | Synthetic conversion rate |
| --- | ---: | ---: | ---: |
| Control | 400 | 40 | 10.0 percent |
| Variant B | 400 | 48 | 12.0 percent |

A gap this size in a synthetic sample of 400 per variant is a prompt to collect more data or run a confirmatory test. It is not proof on its own.

## Guardrails

- Track refunds, complaints, unsubscribe rate, and support contacts alongside conversion.
- Stop early only for harm, bugs, or a pre-set futility rule.
- Do not target offers using sensitive personal attributes.
- Keep eligibility rules explainable to customers in plain language.

## Security review checklist

- [ ] Variant assignment happens server-side or with a tamper-resistant method.
- [ ] Clients cannot choose a cheaper variant by editing local state.
- [ ] Price charged is recalculated server-side at checkout.
- [ ] Experiment logs use opaque references and exclude names and emails.
- [ ] Offer codes are rate-limited and checked for reuse where policy requires it.
- [ ] Example data is synthetic and labeled as synthetic.
