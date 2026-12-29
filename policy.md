# Refund policy

> Fictional policy for a fictional company, written for this demo.

Rules are checked in this order. The first one that applies decides the result.

| Rule | Policy |
|---|---|
| R1 | The order must exist for this customer, be delivered, and not already be refunded. |
| R2 | Final-sale items cannot be refunded unless they arrived damaged or are the wrong item. |
| R3 | Damaged or wrong items must be reported within 30 days of delivery. |
| R4 | For any other reason, the request must be made within 14 days of delivery. |
| R5 | If the customer changed their mind, the item must be unopened and unused. |
| R6 | Eligible refunds over ₹5,000 must be approved by a manager. |
| R7 | Eligible refunds of ₹5,000 or less can be approved by a support agent. |

## How the rules are applied

- Day 30 and day 14 still count. Days are calendar days in India, counted from delivery to the day the request was made.
- If the order passes R1 but the reason or item condition is missing, the result is "needs information". Nothing is guessed.
- Any decision on an order over ₹5,000, including a rejection, is made by a manager.
- A request the rules refuse cannot be approved by anyone in RefundFlow. A person can still reject a request the rules allow.
- The refund is always the full order amount, and each order can be refunded once.

The structured version is in `backend/src/policy/rules.json`. A test checks that both say the same thing.
