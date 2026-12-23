# How Sendpool picks a service

For every email, Sendpool puts your services in order and tries the first one. If that one can't take it, the next one gets the email.

Services that are off, resting or full are left out before it starts.

## The four ways

Choose one on the **Overview**. It applies to the next email.

| Way | Who goes first |
|---|---|
| **Lowest cost** | A service that is free for this email, then the lowest price. |
| **In order** | The lowest **Place in order**, always. This is the default. |
| **Most room left** | The service furthest from its daily or monthly limit. One without limits counts as endless. |
| **Take turns** | The next service each time. |

You set **Place in order** in the settings of a service. New services get 100, and equal numbers go by ID, from A to Z.

## Free emails first

With **Lowest cost**, free emails are used before you pay for any. A service is free for an email while this month's count is below its **Free emails a month**, or when its price is 0.

If several services are free, the one that has used the smallest part of its daily limit goes first. That spreads email over allowances that start again at midnight.

## Prices

Sendpool doesn't know what you pay. Enter **Price per 1,000 emails** in US dollars in the settings of each service. A service without a price goes last with **Lowest cost**. A price of 0 means free, so don't use it for "unknown".

**Saved** on the Overview compares what you spent with sending the same emails through only the first service in your order.

## Limits

**Daily limit** and **Monthly limit** are hard: Sendpool never sends more than that through a service. An empty limit means no limit.

- Every address in To, Cc and Bcc counts as one email.
- Days and months start at midnight UTC.
- Sendpool counts only what it sends itself. If other apps use the same account, set the limit lower.

## When a service fails

Sendpool tries the next service at once when the first one:

- doesn't answer or has an error
- gets too many requests or has reached its own limit
- refuses your key

It stops when the service refuses the email itself, for example because of the From address or a wrong recipient. Another service would most likely refuse it too.

A service that failed rests, so the next emails skip it:

| What happened | How long it rests |
|---|---|
| No answer, or an error at the service | 1 minute |
| Key refused | 5 minutes |
| Too many requests | 15 minutes |
| Its daily limit is reached | Until midnight UTC |

A test from the page of a service goes there even while it rests, so you can check a key you just fixed. If it works, the rest is over.

Sendpool waits 10 seconds for an answer. Over SMTP it waits 10 seconds to connect, then up to 30 seconds for each reply.

## An email can arrive twice

If a service takes too long to answer, it may still have accepted the email. Sendpool can't know, so it sends it through the next one. This is rare. If a double email would do harm, name one service and no others: see [Choose the service yourself](send.md#choose-the-service-yourself).

## Different rules for different email

On **Routes**, press **Add route** to use other rules for some of your email, for example only two services for receipts. A route applies when the email has its tag, comes from its sender domain, or both if you fill in both. The first matching route wins, and the default route takes the rest.

Keep login emails and newsletters on separate routes. If people mark a newsletter as spam, that shouldn't slow down your login emails.
