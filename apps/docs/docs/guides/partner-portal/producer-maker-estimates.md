---
title: "Getting a design made by a maker: estimates and deposit"
sidebar_label: "Maker estimates and deposit"
sidebar_position: 1
---

# Getting a design made by a maker

A **producer** (a partner on the producer plan) can have their own design made by
another partner, a **maker**. This is the only way to get a design made by someone
else on JYT. JYT itself makes things through its makers, so the flow is the same
either way.

The flow in five steps:

1. The producer asks up to 5 makers for an estimate.
2. Each maker answers. The price is filled in from **their own rate card**, and they
   can change it before sending.
3. The producer compares the answers and accepts one, paying a **50% deposit**
   through JYT.
4. Once the deposit is confirmed, the maker gets the job at the agreed price and
   accepts it.
5. The balance is paid later. If the maker turns the job down, the producer's money
   is shown as owed back.

The screenshots below are from an end-to-end run on 2026-12-05. It used the demo
producer *Meera Textiles* and makers *Kantha Collective* and *Lucknow Chikan Works*,
with a PayU **test** payment.

## 1. The producer asks makers

On the design page, under **Maker estimates**, choose **Ask makers**. Describe the
work: the technique, how many pieces, the size, how intricate it is, the finishes,
the look, and a note. Then tick up to 5 makers.

Only makers who **take work from other partners** and have a rate for that technique
are listed. Each one shows their own rate and what this job would come to.

![Ask makers for an estimate](/img/guides/producer-estimates/02-producer-ask-makers.png)

:::tip
The search also filters on **Material**. If nobody shows up, leave Material empty and
put it in "Describe the look".
:::

## 2. Each maker answers

The request arrives in the maker's **What can you make?** inbox, marked *Needs your
answer*.

![Maker inbox](/img/guides/producer-estimates/04a-makerA-inbox.png)

The answer is already filled in from the maker's rate card, for example
INR 1,000 × 12 + INR 500 setup = INR 12,500. The maker can change any of it, choose
*With changes* or *I can't take this*, and send. A sent price **holds for 14 days**.

![Maker's estimate, pre-filled from their rate card](/img/guides/producer-estimates/04b-makerA-estimate.png)

## 3. The producer compares and accepts

The design page shows every maker's answer side by side. The cheapest firm one is
marked **Lowest**, and "as on their card" shows the maker kept their own rate.

![Comparing estimates](/img/guides/producer-estimates/06-producer-compare.png)

**Accept** asks for confirmation and says exactly what happens next: a 50% deposit
now, the balance later, the job sent once the deposit is confirmed, and the other
estimates closed.

![Accept and pay deposit](/img/guides/producer-estimates/07-producer-accept-confirm.png)

The PayU page opens for the deposit. Until it is paid, the estimate shows
*Waiting for your payment*, with **Pay deposit** and **Withdraw**.

![PayU deposit page](/img/guides/producer-estimates/09-payu-deposit-page.png)

![Waiting for the deposit](/img/guides/producer-estimates/08-producer-waiting-for-payment.png)

:::info Nothing reaches the maker before the money does
The maker is not told and gets no job until **PayU confirms** the deposit. The
payment is checked with PayU, not just taken from the webhook. If PayU's webhook
never arrives, pressing **Pay deposit** again asks PayU first and records a payment
that already went through.
:::

## 4. The maker gets the job

Once the deposit is confirmed, the producer's row shows *Paid INR 4,800 of INR 9,600*,
**Pay balance**, and **View job**.

![Deposit paid](/img/guides/producer-estimates/10-producer-deposit-paid.png)

The maker is notified (bell, plus WhatsApp if connected): *"Your estimate was
accepted … Accept the job to start."*

![Maker notification](/img/guides/producer-estimates/11-maker-notification.png)

The job opens in the maker's orders at the agreed price, here INR 9,600. The maker
accepts it and then starts, finishes and completes it with the usual steps.

![The maker's job](/img/guides/producer-estimates/12-maker-job.png)

![The maker accepted the job](/img/guides/producer-estimates/13-maker-job-accepted.png)

The producer's **View job** opens their own record of the job.

![The producer's job](/img/guides/producer-estimates/15-producer-job.png)

## Withdrawing before paying

An accepted estimate that is **not paid yet** can be withdrawn. The bill and its
payment link are cancelled, and the request opens again so another maker can be
chosen. Once any money is in, the job has gone to the maker and it can no longer be
withdrawn.

![Accepted, not paid](/img/guides/producer-estimates/16-producer-second-accepted-unpaid.png)

![Withdrawn: the request is open again](/img/guides/producer-estimates/18-producer-withdrawn-reopened.png)

## If the maker turns the job down

The producer's job and the maker's job are both cancelled, and the request reopens.
That maker shows as *Maker turned the job down* and cannot be picked again for this
request. What the producer paid is credited back on their bill (shown as owed back),
and JYT staff get a notice to send the refund. This path is covered by the automated
tests. It was not part of the recorded run, because it needs a second real payment.

The maker always says why: no time or people, can't get the material, can't make the
date, or something else in their own words. On WhatsApp they pick from the same list.
The producer reads the reason in the notice and on the estimate.

## Where the finished pieces go

The producer picks one of their own warehouses under **Delivery** on the job. If JYT
has set the place, the page says *JYT set where these pieces go*, and only JYT can
change it.

## If pieces turn out bad after the check

For 7 days after passing the work, the producer can **report failed pieces**. The maker
is asked to redo them. If the maker is not paid yet, their pay waits until they finish
the rework, or JYT settles the report. A payment already made is not taken back.

## Money, in one place

| Who | What |
| --- | --- |
| Producer → JYT | The estimate's total, through a producer bill (the same bill used for material purchases): 50% deposit, then the balance. |
| JYT → maker | The agreed total, through the usual partner payout, which staff approve. |
| Producer's own job | Counted as the producer's own expense, never as something we pay them. |

## Not built yet

- **When the balance is due.** Planned: after a quality-check task done by the
  producer. The maker's payout will wait for the balance too. Until then, staff must
  not approve the maker's payout before the balance is paid.
- **Getting the goods from the maker to the producer.** A finished job's goods are
  recorded at the maker's location.
- **Materials and the maker's job on one bill.**
