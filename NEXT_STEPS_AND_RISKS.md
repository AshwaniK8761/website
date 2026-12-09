# Next steps and risks

| Priority | Remaining work |
|---|---|
| Launch blocker | SEC-06 to SEC-08 require owner authorization. These affect access to wallet records and transactions. Razorpay, payments and wallet top-up remain deferred. The default phone in src/services/razorpayService.ts also remains. |
| Launch blocker | SEC-16 requires an owner-led credential response, rotation, and a decision about repository history. |
| High | npm audit reported six high and one moderate finding. Review the dependency paths and compatible updates, then repeat the build and tests. |
| High | Complete the client, expert and admin browser matrix, including realtime delivery, lazy-loading transitions, concurrent KYC replacement, notification delivery and account deletion. Test outages and cross-device consistency. |
| High | Exercise interrupted and parallel signed uploads, replacement, orphan cleanup, browser CORS and storage policy enforcement. The 5 MiB owner upload/confirm/delete passed in the local stand-in, and browser confirmation passed at both widths. |
| Medium | Verify cross-device behavior of server-backed admin/expert state, public-field compatibility, session revocation across instances, and scope of text and URL validation. |
| Medium | Finish keyboard and contrast checks, consent email delivery, legal review, and loading/layout checks for all routes. |
| Medium | The initial JS entry, React and motion chunks total 622.73 kB before compression in the sandbox build. Re-measure after the final build and investigate deferring motion where possible. |
| Editorial | Build and browser article sources now use published CMS records. Recheck that the production CMS read policy exposes the intended articles. Review any byline edits made after migration 12 before rollback. |
| Owner decision | Confirm the wording for simulated payouts before changing the ledger copy. |

## Deferred to the payment workflow (owner decision, 8 Dec 2026)
- `/api/wallet/deposit` lets any signed-in user credit their own wallet with no verified payment; the simulated UPI top-up depends on it. Must be replaced by a server-verified payment (e.g. Razorpay webhook) before public launch.
- `/api/project-reviews/:id/pay` with a non-wallet method marks a review paid without verifying a payment.
Both are launch blockers while real money or credit can be used.
