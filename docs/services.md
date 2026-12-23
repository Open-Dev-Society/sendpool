<!-- Written by packages/dashboard/docs.test.ts from the catalog. Don't edit it: change packages/providers/src and run pnpm test -u. -->

# Services

What each service needs, with links to its own pages. Free plans and rules change, so each one has the date it was read.

Connect one account at each service. [Why](connect.md#one-account-per-service)

## Services that report deliveries and bounces

Connect these with a key. After you [turn on delivery tracking](delivery.md), Sendpool knows what happened to each email.

### Resend

- Get the key: [open resend.com](https://resend.com/api-keys).
- The key starts with `re_`.
- Free: 3,000 a month, 100 a day emails. Free transactional plan. Received emails share both quotas. The daily window resets at 00:00 UTC. ([source](https://resend.com/docs/knowledge-base/account-quotas-and-limits), 22 December 2026)
- Rule: Resend forbids creating or using multiple accounts to circumvent quotas.
- In Sendpool you can verify a domain and turn on delivery tracking.

### Amazon SES

- Get the key: [open console.aws.amazon.com](https://console.aws.amazon.com/iam/). Open Users, pick a user, then Security credentials.
- The key starts with `AKIA`.
- Also needed: Secret access key, Region.
- Before you pay or get approved: 200 a day emails. Sandbox ceiling only. Production quotas are account-specific. There is no reliable SES-specific monthly free quota on the current pricing page. ([source](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html), 22 December 2026)
- Verify your domain and add the webhook on its own site.

### Postmark

- Get the key: [open account.postmarkapp.com](https://account.postmarkapp.com). Open your server, then API Tokens.
- Free: 100 a month emails. Free Developer plan. The pricing page lists the daily email limit as unlimited. ([source](https://postmarkapp.com/pricing), 22 December 2026)
- In Sendpool you can turn on delivery tracking.

### Mailgun

- Get the key: [open app.mailgun.com](https://app.mailgun.com/settings/api_security).
- Also needed: Sending domain.
- Free: 3,000 a month, 100 a day emails. Free plan. ([source](https://www.mailgun.com/pricing/), 22 December 2026)
- Rule: Mailgun's acceptable use policy allows one free account per company, per email platform, without written consent.
- In Sendpool you can verify a domain and turn on delivery tracking.

### Twilio SendGrid

- Get the key: [open app.sendgrid.com](https://app.sendgrid.com/settings/api_keys).
- The key starts with `SG.`.
- Before you pay or get approved: 100 a day emails. 60-day trial only. Do not treat this as an ongoing monthly ceiling. ([source](https://www.twilio.com/en-us/products/email-api/pricing), 22 December 2026)
- Rule: Twilio's acceptable use policy forbids bypassing service limitations. SendGrid retired its permanent free plan on 27 May 2025.
- In Sendpool you can verify a domain, confirm one address and turn on delivery tracking.

### Brevo

- Get the key: [open app.brevo.com](https://app.brevo.com/settings/keys/api).
- The key starts with `xkeysib-`.
- Free: 300 a day emails. Free plan, once Brevo approves the account for sending. No separate monthly cap was stated. Unused daily sends do not roll over, as read on 16 November 2026; that help page could not be re-read. ([source](https://www.brevo.com/pricing/), 22 December 2026)
- In Sendpool you can verify a domain, confirm one address and turn on delivery tracking.

### MailerSend

- Get the key: [open app.mailersend.com](https://app.mailersend.com/domains). Open Developer Tools, then API tokens.
- The key starts with `mlsn.`.
- Free: 500 a month, 100 a day emails. Free plan, once MailerSend approves the account. The monthly figure is per 30-day period. ([source](https://www.mailersend.com/help/plans-features-and-limits), 22 December 2026)
- Rule: MailerSend's terms forbid creating multiple accounts unless MailerSend allows it.
- Verify your domain and add the webhook on its own site.

### SMTP2GO

- Get the key: [open app.smtp2go.com](https://app.smtp2go.com/). Open Sending, then API Keys.
- The key starts with `api-`.
- Free: 1,000 a month, 200 a day emails. Free plan. Until a sender domain is verified there is also a 25 email per hour cap, which Sendpool does not track separately. ([source](https://developers.smtp2go.com/docs/rate-limiting), 22 December 2026)
- Rule: SMTP2GO says businesses must not create more than 10 free-plan accounts.
- Verify your domain and add the webhook on its own site.

### Mailjet

- Get the key: [open app.mailjet.com](https://app.mailjet.com/account/apikeys).
- Also needed: Secret key.
- Free: 6,000 a month, 200 a day emails. Free plan. ([source](https://www.mailjet.com/pricing/), 22 December 2026)
- Rule: Mailjet uses the Sinch acceptable use policy: one free account per platform without written consent.
- Verify your domain and add the webhook on its own site.

### Mailtrap

- Get the key: [open mailtrap.io](https://mailtrap.io/api-tokens).
- Free: 4,000 a month, 150 a day emails. Email Sending free plan. Inbound shares the monthly quota on Mailtrap's side. ([source](https://docs.mailtrap.io/account-and-organization/billing/plans), 22 December 2026)
- Verify your domain and add the webhook on its own site.

### Elastic Email

- Get the key: [open app.elasticemail.com](https://app.elasticemail.com/marketing/settings/new/manage-api).
- Free: 3,000 a month, 100 a day emails. Free plan. Each attachment counts as one more email toward the daily 100 on Elastic Email's side. ([source](https://elasticemail.com/email-api-pricing), 22 December 2026)
- Rule: Elastic Email allows only one account to receive free email credits.
- Verify your domain and add the webhook on its own site.

### Plunk

- Get the key: [open next-app.useplunk.com](https://next-app.useplunk.com). Open Settings, then General, then API keys.
- The key starts with `sk_`.
- Free: 1,000 a month emails. Hosted free plan. Sends and inbound share the allowance. No daily cap was found on the official pages. ([source](https://docs.useplunk.com/billing), 22 December 2026)
- Verify your domain and add the webhook on its own site.

### Mailchimp Transactional (Mandrill)

- Get the key: [open mandrillapp.com](https://mandrillapp.com/settings).
- Verify your domain and add the webhook on its own site.

### SparkPost

- Get the key: [open app.sparkpost.com](https://app.sparkpost.com/account/api-keys).
- Verify your domain and add the webhook on its own site.

### Zoho ZeptoMail

- Get the key: [open cpaas.zoho.com](https://cpaas.zoho.com/). Open your Agent, then SMTP/API.
- Verify your domain and add the webhook on its own site.

## Services over SMTP

Connect these with a username and a password. They can't report later bounces. [What that means](delivery.md#services-over-smtp)

### AhaSend

- Login: An SMTP credential's username and password, not an API key.
- Get it: [open dash.ahasend.com](https://dash.ahasend.com). Open Credentials, then Create Credential.
- Server: `send.ahasend.com`, port 587, STARTTLS.
- Free: 1,000 a month emails. Free plan. Campaigns share the allowance. New accounts also start with a low hourly limit. ([source](https://ahasend.com/pricing), 23 December 2026)
- [Its own SMTP page](https://ahasend.com/docs/smtp.md)

### AutoSend

- Login: The word autosend, and the project's SMTP key.
- Server: `smtp.autosend.com`, port 587, STARTTLS.
- [Its own SMTP page](https://docs.autosend.com/quickstart/smtp.md)

### Bird

- Login: The word bird, and a bk_eu1_ API key. Or: The word bird, and a bk_us1_ API key.
- Get it: [open bird.com](https://bird.com/dashboard/w/api-keys).
- Servers: EU `eu1.smtp.bird.com`, port 587, STARTTLS; US `us1.smtp.bird.com`, port 587, STARTTLS.
- Free: 1,000 a month, 50 a day emails. Free plan. Sending stops at the limit. ([source](https://bird.com/en-ch/pricing/email), 23 December 2026)
- [Its own SMTP page](https://bird.com/en-ch/docs/guides/email/smtp)

### Emailit

- Login: The word emailit, and an API key.
- Get it: [open dash.emailit.com](https://dash.emailit.com). Open Email API, then API Keys.
- Server: `smtp.emailit.com`, port 587, STARTTLS.
- Free: 3,000 a month, 100 a day emails. Free plan, counted in credits. The 100 a day limit lifts after a first credit purchase. ([source](https://emailit.com/pricing/), 23 December 2026)
- [Its own SMTP page](https://emailit.com/docs/smtp/settings/)

### EmailLabs

- Login: The SMTP account, like 1.accountname.smtp, and its password.
- Server: `smtp-relay.emaillabs.net.pl`, port 587, STARTTLS.
- [Its own SMTP page](https://docs.emaillabs.io/en/integrations/smtp)

### HubSpot transactional email

- Login: An SMTP API token's ID, and its password.
- Servers: everywhere else `smtp.hubapi.com`, port 587, STARTTLS; EU `smtp-eu1.hubapi.com`, port 587, STARTTLS.
- [Its own SMTP page](https://developers.hubspot.com/docs/api-reference/latest/marketing/transactional-emails/guide.md)

### Inboxroad

- Login: The SMTP username and password from the dashboard.
- Get it: [open app.inboxroad.com](https://app.inboxroad.com/dashboard/connect-smtp).
- Server: `smtp.deliverabilitymanager.net`, port 587, STARTTLS.
- Free: 1,000 a month emails. 1,000 free emails each month. ([source](https://www.inboxroad.com/pricing/), 23 December 2026)
- [Its own SMTP page](https://www.inboxroad.com/help/sending-via-smtp/)

### Infobip

- Login: Your username and password, or the word App and an API key.
- Servers: Europe `smtp-api.infobip.com`, port 587, STARTTLS; Great Britain `smtp-api-gb1.infobip.com`, port 587, STARTTLS; India `smtp-api-mum.infobip.com`, port 587, STARTTLS; Indonesia `smtp-api-id.infobip.com`, port 587, STARTTLS; Mexico `smtp-api-mx1.infobip.com`, port 587, STARTTLS; Pakistan `smtp-api-pk2.infobip.com`, port 587, STARTTLS; Qatar `smtp-api-qa1.infobip.com`, port 587, STARTTLS; Saudi Arabia `smtp-api-sa3.infobip.com`, port 587, STARTTLS; Türkiye `smtp-api-tr1.infobip.com`, port 587, STARTTLS; UAE `smtp-api-ae2.infobip.com`, port 587, STARTTLS; US `smtp-api-us.infobip.com`, port 587, STARTTLS.
- [Its own SMTP page](https://www.infobip.com/docs/email/email-over-smtp/smtp-api-integration)

### JetEmail

- Login: The SMTP user and its password.
- Get it: [open dash.jetemail.com](https://dash.jetemail.com). Open Outbound, then SMTP.
- Servers: everywhere else `relay.jetsmtp.net`, port 587, STARTTLS; EU `relay-eu.jetsmtp.net`, port 587, STARTTLS.
- Free: 3,000 a month emails. Free plan for outbound email. ([source](https://jetemail.com/pricing), 23 December 2026)
- [Its own SMTP page](https://jetemail.com/docs/outbound/getting-started)

### Lettermint

- Login: The word lettermint, and a project API token.
- Get it: [open app.lettermint.co](https://app.lettermint.co/projects). Open your project, then API tokens, and turn on Enable SMTP.
- Server: `smtp.lettermint.co`, port 587, STARTTLS.
- Free: 300 a month emails. Free plan. Transactional, broadcast and inbound emails share the allowance. ([source](https://lettermint.co/pricing), 23 December 2026)
- [Its own SMTP page](https://lettermint.co/docs/guides/send-email-with-smtp.md)

### Lettr

- Login: The word lettr, and an API key.
- Get it: [open app.lettr.com](https://app.lettr.com/api-keys).
- Server: `smtp.lettr.com`, port 587, STARTTLS.
- Free: 3,000 a month, 100 a day emails. Free plan for transactional email, with one sending domain. ([source](https://lettr.com/pricing/), 23 December 2026)
- [Its own SMTP page](https://docs.lettr.com/quickstart/smtp/introduction)

### Maileroo

- Login: The SMTP account's address and password.
- Get it: [open app.maileroo.com](https://app.maileroo.com). Open Domains, pick your domain, then SMTP Accounts.
- Server: `smtp.maileroo.com`, port 587, STARTTLS.
- Free: 3,000 a month emails. Free plan. Inbound has its own separate allowance. ([source](https://maileroo.com/pricing), 23 December 2026)
- [Its own SMTP page](https://maileroo.com/docs/smtp-relay/server-configuration)

### MailPace

- Login: The domain's API token in both fields.
- Server: `smtp.mailpace.com`, port 587, STARTTLS.
- [Its own SMTP page](https://docs.mailpace.com/integrations/smtp/)

### Netcore Email API

- Login: The SMTP username and password.
- Get it: [open cpaasdocs.netcore.ai](https://cpaasdocs.netcore.ai/docs/smtp-integration-with-netcore). In your Netcore dashboard, open Settings, then Integrations.
- Server: `smtp.netcorecloud.net`, port 587, STARTTLS.
- Free: 100 a day emails. Forever Free Plan. The first month is higher: 30,000 credits, up to 1,000 a day. ([source](https://cpaasdocs.netcore.ai/docs/what-is-forever-free-plan.md), 23 December 2026)
- [Its own SMTP page](https://cpaasdocs.netcore.ai/docs/smtp-integration-with-netcore.md)

### SendLayer

- Login: The domain's SMTP username and password.
- Server: `smtp.sendlayer.net`, port 587, STARTTLS.
- [Its own SMTP page](https://sendlayer.com/docs/smtplib/)

### SendPost

- Login: The SMTP username and password.
- Server: `smtp.sendpost.io`, port 587, STARTTLS.
- [Its own SMTP page](https://docs.sendpost.io/api-reference/introduction.md)

### SendPulse

- Login: The SMTP login and password.
- Get it: [open login.sendpulse.com](https://login.sendpulse.com/smtp/). Open SMTP, Settings, General, then Create SMTP password.
- Server: `smtp-pulse.com`, port 465, TLS.
- Free: 12,000 a month emails. Free Basic plan, limited to 50 messages per hour. ([source](https://sendpulse.com/pricing/smtp), 23 December 2026)
- [Its own SMTP page](https://sendpulse.com/knowledge-base/smtp/smtp-sendpulse-phpmailer)

### Sidemail

- Login: Any username, and an API key as the password.
- Server: `mx.sidemail.net`, port 587, STARTTLS.
- [Its own SMTP page](https://sidemail.io/docs/smtp-relay/)

### SMTP.com

- Login: The sender's login and password.
- Server: `send.smtp.com`, port 2525, STARTTLS.
- [Its own SMTP page](https://knowledge.smtp.com/s/article/PHPMailer-Mail-Setup)

### SocketLabs

- Login: An SMTP credential's username and password.
- Server: `smtp.socketlabs.com`, port 587, STARTTLS.
- [Its own SMTP page](https://help.socketlabs.com/docs/secure-connections-ssltls-to-the-inbound-smtp-gateway)

### Telnyx Email

- Login: The word apikey, and an API key.
- Server: `smtp.telnyx.com`, port 587, STARTTLS.
- [Its own SMTP page](https://developers.telnyx.com/docs/messaging/email/smtp-migration-guides.md)

### Tipimail

- Login: The SMTP username, and an API key.
- Server: `smtp.tipimail.com`, port 587, STARTTLS.
- [Its own SMTP page](https://docs.tipimail.com/en/guide/settings/smtp_apis/)

### turboSMTP

- Login: The Consumer Key, and the Consumer Secret.
- Get it: [open dashboard.serversmtp.com](https://dashboard.serversmtp.com). Open Settings, Integrations, then API Keys.
- Servers: everywhere else `pro.turbo-smtp.com`, port 587, STARTTLS; EU `pro.eu.turbo-smtp.com`, port 587, STARTTLS.
- Free: 200 a day emails. Free plan with no time limit. ([source](https://serversmtp.com/pricing/), 23 December 2026)
- [Its own SMTP page](https://serversmtp.com/docs/get-started/smtp-configuration)

### Zoho ZeptoMail over SMTP

- Login: The word emailapikey, and the agent's SMTP password.
- Servers: Australia `smtp.zeptomail.com.au`, port 587, STARTTLS; Canada `smtp.zeptomail.ca`, port 587, STARTTLS; China `smtp.zeptomail.com.cn`, port 587, STARTTLS; EU `smtp.zeptomail.eu`, port 587, STARTTLS; India `smtp.zeptomail.in`, port 587, STARTTLS; Japan `smtp.zeptomail.jp`, port 587, STARTTLS; UK `smtp.zeptomail.uk`, port 587, STARTTLS.
- [Its own SMTP page](https://www.zoho.com/cpaas/articles/sending-transactional-emails-from-intranet.html)

### Alibaba Cloud DirectMail

- Login: The sending account's SMTP login from the DirectMail console.
- Servers: China, Hangzhou `smtpdm.aliyun.com`, port 465, TLS; Germany, Frankfurt `smtpdm-eu-central-1.aliyuncs.com`, port 465, TLS; Singapore `smtpdm-ap-southeast-1.aliyuncs.com`, port 465, TLS; US, Virginia `smtpdm-us-east-1.aliyuncs.com`, port 465, TLS.
- [Its own SMTP page](https://www.alibabacloud.com/help/en/direct-mail/smtp-endpoints)

### Azure Communication Services

- Login: The SMTP username resource, and the Entra app's client secret.
- Server: `smtp.azurecomm.net`, port 587, STARTTLS.
- Being retired: closed to new customers since 23 October 2026, and ends on 30 September 2028. ([source](https://learn.microsoft.com/en-us/azure/communication-services/acs-retirement-and-breaking-changes-guide))
- [Its own SMTP page](https://learn.microsoft.com/en-us/azure/communication-services/quickstarts/email/send-email-smtp/smtp-authentication)

### Cloudflare Email Service

- Login: The word api_token, and an API token that may send email.
- Server: `smtp.mx.cloudflare.net`, port 465, TLS.
- New accounts start with a low daily quota that grows with reputation. ([source](https://developers.cloudflare.com/email-service/platform/limits/))
- [Its own SMTP page](https://developers.cloudflare.com/email-service/api/send-emails/smtp/)

### NHN Cloud Email

- Login: The AppKey, and the SecretKey.
- Server: `smtp-mail.nhncloudservice.com`, port 587, STARTTLS.
- [Its own SMTP page](https://docs.nhncloud.com/en/Notification/Email/en/smtp-guide/)

### Oracle Cloud Email Delivery

- Login: SMTP credentials generated for your OCI user.
- Get it: [open docs.oracle.com](https://docs.oracle.com/en-us/iaas/Content/Email/Reference/gettingstarted_topic-create-smtp-credentials.htm). In the Oracle Cloud Console, open Profile, User settings, Saved passwords, then SMTP credentials.
- Server: your own host, port 465, TLS.
- Free: 3,000 a month emails. Always Free allowance. Accounts still on the free trial can send only 200 in 24 hours. ([source](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm), 23 December 2026)
- The console shows your region's public endpoint under SMTP sending information.
- [Its own SMTP page](https://docs.oracle.com/en-us/iaas/Content/Email/Tasks/configuresmtpconnection.htm)

### Scaleway Transactional Email

- Login: The Project ID, and the secret key of an API key.
- Get it: [open console.scaleway.com](https://console.scaleway.com). Open IAM & API keys, then API keys.
- Server: `smtp.tem.scaleway.com`, port 587, STARTTLS.
- Free: 300 a month emails. Essential plan, per organization. Emails past 300 are billed. ([source](https://www.scaleway.com/en/docs/transactional-email/faq/), 23 December 2026)
- [Its own SMTP page](https://www.scaleway.com/en/docs/transactional-email/reference-content/smtp-configuration/)

### Tencent Cloud SES

- Login: The sender's SMTP login from the SES console.
- Servers: China site, Guangzhou `gz-smtp.qcloudmail.com`, port 465, TLS; China site, Hong Kong `smtp.qcloudmail.com`, port 465, TLS; International `sg-smtp.qcloudmail.com`, port 465, TLS.
- [Its own SMTP page](https://www.tencentcloud.com/document/product/1084/44457)

### Yandex Cloud Postbox

- Login: The API key's ID, and its secret part.
- Get it: [open console.yandex.cloud](https://console.yandex.cloud/link/iam). Open Service accounts, pick the account, then API keys.
- Server: `postbox.cloud.yandex.net`, port 587, STARTTLS.
- Free: 2,000 a month emails. Each recipient counts as one email. Emails past 2,000 are billed. ([source](https://docs.yandex.cloud/int/en/postbox/pricing.md), 23 December 2026)
- [Its own SMTP page](https://docs.yandex.cloud/int/en/postbox/operations/send-email.md)

### Acumbamail

- Login: Your Acumbamail username, and your API token or password.
- Server: `smtp.acumbamail.com`, port 587, STARTTLS.
- [Its own SMTP page](https://soporte.acumbamail.com/article/69-configurar-el-envio-de-email-transaccional)

### blastengine

- Login: The SMTP ID and password.
- Server: `smtp.engn.jp`, port 587, STARTTLS.
- [Its own SMTP page](https://blastengine.jp/smtprelay-setup/)

### DashaMail

- Login: The SMTP login and password from your account.
- Server: `smtps.dashasender.ru`, port 465, TLS.
- [Its own SMTP page](https://dashamail.ru/smtp/)

### EngageLab

- Login: The API_USER, and its API_KEY.
- Servers: Singapore `smtp.engagelab.cc`, port 465, TLS; Türkiye `smtp-tr.engagelab.com`, port 465, TLS.
- [Its own SMTP page](https://www.engagelab.com/docs/email/smtp/access-via-smtp)

### EnvíaloSimple Transaccional

- Login: The SMTP user and password shown for your domain.
- Server: `smtp.envialosimple.email`, port 587, STARTTLS.
- Needs TLS 1.3.
- [Its own SMTP page](https://soporte.donweb.com/es/articles/16019223-envialosimple-transaccional-configurar-el-envio-por-smtp)

### Mailercloud

- Login: The username and password from Settings, SMTP Configuration.
- Server: `smtp-prod.mailrcld.com`, port 587, STARTTLS.
- [Its own SMTP page](https://apidoc.mailercloud.com/guides/smtp-relay.md)

### Mailketing

- Login: The username and password from the SMTP Access page.
- Server: `smtp.mailketing.id`, port 465, TLS.
- [Its own SMTP page](https://mailketing.co.id/host-smtp-mailketing-konfigurasi-lengkap/)

### SendCloud (sendcloud.net)

- Login: The API_USER, and its API_KEY.
- Server: `smtp587.sendcloud.net`, port 587, STARTTLS.
- [Its own SMTP page](https://www.sendcloud.net/doc/en/faq/)

### SMTPeter

- Login: The SMTP login made in the dashboard.
- Server: `mail.smtpeter.com`, port 587, STARTTLS.
- [Its own SMTP page](https://www.smtpeter.com/en/documentation/smtp-ports)

### Comcast Xfinity

- Login: Comcast.net address and password.
- Server: `smtp.comcast.net`, port 465, TLS.
- [Its own SMTP page](https://www.xfinity.com/support/articles/email-client-programs-with-xfinity-email)

### Daum Mail

- Login: Daum ID and an app password.
- Server: `smtp.daum.net`, port 465, TLS.
- [Its own SMTP page](https://cs.daum.net/faq/service/43/category/9234/detail/30863)

### Disroot

- Login: Disroot username and password.
- Server: `disroot.org`, port 587, STARTTLS.
- [Its own SMTP page](https://howto.disroot.org/en/tutorials/email/settings)

### DreamHost

- Login: Full email address and mailbox password.
- Server: `smtp.dreamhost.com`, port 587, STARTTLS.
- [Its own SMTP page](https://help.dreamhost.com/hc/en-us/articles/214918038-Email-client-configuration-overview)

### Fastmail

- Login: Full email address and an app password.
- Server: `smtp.fastmail.com`, port 465, TLS.
- Not a bulk sending service. Fastmail closes accounts that send duplicative email. ([source](https://www.fastmail.com/help/articles/1500000277382/))
- [Its own SMTP page](https://www.fastmail.com/help/articles/1500000278342/)

### Forward Email

- Login: The alias address, and the password generated for it.
- Server: `smtp.forwardemail.net`, port 465, TLS.
- New senders start at 300 messages a day, 900 on the Team plan.
- [Its own SMTP page](https://forwardemail.net/en/faq)

### Gandi Mail

- Login: Full email address and mailbox password.
- Server: `mail.gandi.net`, port 465, TLS.
- [Its own SMTP page](https://docs.gandi.net/en/gandimail/standard_email_settings/)

### Gmail

- Login: Full email address and an app password.
- Server: `smtp.gmail.com`, port 587, STARTTLS.
- Google limits an account to 500 emails a day. ([source](https://support.google.com/mail/answer/22839?hl=en))
- [Its own SMTP page](https://support.google.com/mail/answer/7104828?hl=en)

### GMX

- Login: Full email address and mailbox password.
- Server: `mail.gmx.com`, port 587, STARTTLS.
- [Its own SMTP page](https://support.gmx.com/pop-imap/imap/outlook.html)

### Google Workspace

- Login: Full email address and an app password.
- Server: `smtp.gmail.com`, port 587, STARTTLS.
- 2,000 messages a day per user, 500 on a trial. ([source](https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace))
- [Its own SMTP page](https://knowledge.workspace.google.com/admin/gmail/send-email-from-a-printer-scanner-or-app)

### Hetzner webhosting mail

- Login: Full email address and mailbox password.
- Server: `mail.your-server.de`, port 587, STARTTLS.
- [Its own SMTP page](https://docs.hetzner.com/managed/email/set-up-email-account/setting-up-an-email-account/)

### Hostinger Email

- Login: Full email address and mailbox password.
- Server: `smtp.hostinger.com`, port 465, TLS.
- [Its own SMTP page](https://www.hostinger.com/support/4305847-set-up-hostinger-email-on-your-applications-and-devices/)

### Hover

- Login: Full email address and mailbox password.
- Server: `mail.hover.com`, port 465, TLS.
- [Its own SMTP page](https://support.hover.com/support/solutions/articles/201000064702-set-up-hover-email-in-a-mail-client)

### iCloud Mail

- Login: Full iCloud address and an app-specific password.
- Server: `smtp.mail.me.com`, port 587, STARTTLS.
- For personal use. Unsolicited bulk email is prohibited. ([source](https://support.apple.com/en-us/102198))
- [Its own SMTP page](https://support.apple.com/en-us/102525)

### ImprovMX

- Login: The alias address, and its SMTP password.
- Server: `smtp.improvmx.com`, port 587, STARTTLS.
- [Its own SMTP page](https://help.improvmx.com/improvmx-smtp-how-tos/how-to-use-improvmx-smtp-with-thunderbird)

### Infomaniak Mail

- Login: Full email address and the password generated for it.
- Server: `mail.infomaniak.com`, port 587, STARTTLS.
- [Its own SMTP page](https://www.infomaniak.com/en/support/faq/2427)

### IONOS Mail

- Login: Full email address and mailbox password.
- Server: `smtp.ionos.com`, port 465, TLS.
- [Its own SMTP page](https://www.ionos.com/help/email/general-topics/ionos-mail-server-details-for-imap-pop3-and-smtp/)

### Kolab Now

- Login: Primary email address and password.
- Server: `smtp.kolabnow.com`, port 465, TLS.
- [Its own SMTP page](https://kb.kolabnow.com/documentation/client-smtp-settings)

### Loopia

- Login: Full email address and mailbox password.
- Server: `mailcluster.loopia.se`, port 465, TLS.
- [Its own SMTP page](https://support.loopia.com/wiki/email-servers/)

### mail.com

- Login: Full email address and mailbox password.
- Server: `smtp.mail.com`, port 587, STARTTLS.
- [Its own SMTP page](https://support.mail.com/pop-imap/pop3/serverdata.html)

### Mail.ru

- Login: Full email address and a password for external apps.
- Server: `smtp.mail.ru`, port 465, TLS.
- [Its own SMTP page](https://help.mail.ru/mail/mailer/popsmtp/)

### mailbox.org

- Login: Full email address and mailbox password.
- Server: `smtp.mailbox.org`, port 465, TLS.
- [Its own SMTP page](https://kb.mailbox.org/en/private/e-mail/e-mail-configuration/)

### Mailfence

- Login: Mailfence username and password.
- Server: `smtp.mailfence.com`, port 465, TLS.
- [Its own SMTP page](https://mailfence.com/en/faq.jsp)

### Mailo

- Login: Full email address and mailbox password.
- Server: `mail.mailo.com`, port 465, TLS.
- [Its own SMTP page](https://faq.mailo.com/problemes/je-narrive-pas-a-envoyer-de-mails-depuis-mon-logiciel-ou-mon-app-de-smartphone-que-se-passe-t-il.htm)

### Microsoft 365

- Login: Mailbox address and password. SMTP AUTH must be on for the mailbox.
- Server: `smtp.office365.com`, port 587, STARTTLS.
- 10,000 recipients a day, 30 messages a minute, no bulk mail. Microsoft starts turning password logins off by default at the end of January 2027. ([source](https://techcommunity.microsoft.com/blog/exchange/reminder-smtp-auth-basic-authentication-will-be-disabled-by-default-soon/4583078))
- [Its own SMTP page](https://learn.microsoft.com/en-us/exchange/mail-flow-best-practices/how-to-set-up-a-multifunction-device-or-application-to-send-email-using-microsoft-365-or-office-365)

### Migadu

- Login: Full email address and mailbox password.
- Server: `smtp.migadu.com`, port 465, TLS.
- Each plan has an outgoing limit. Mail is rejected 25% above it. ([source](https://migadu.com/pricing/))
- [Its own SMTP page](https://www.migadu.com/guides/)

### Namecheap Private Email

- Login: Full email address, and an application password for it.
- Server: `mail.privateemail.com`, port 465, TLS.
- [Its own SMTP page](https://www.namecheap.com/support/knowledgebase/article.aspx/1179/2175/general-private-email-configuration-for-mail-clients-and-mobile-devices/)

### OVHcloud MX Plan

- Login: Full email address and mailbox password.
- Servers: Americas, Asia Pacific `smtp.mail.ovh.ca`, port 465, TLS; Europe, Africa `smtp.mail.ovh.net`, port 465, TLS.
- About 200 emails an hour per account.
- [Its own SMTP page](https://docs.ovhcloud.com/en/guides/web-cloud/web-hosting/email-sending-best-practices.md)

### Posteo

- Login: Full email address and password.
- Server: `posteo.de`, port 465, TLS.
- [Its own SMTP page](https://posteo.de/en/help/how-do-i-set-up-posteo-in-an-email-client-pop3-imap-and-smtp)

### Proton Mail

- Login: The address, and an SMTP token made for it.
- Server: `smtp.protonmail.ch`, port 587, STARTTLS.
- Hourly and daily limits apply. ([source](https://proton.me/support/email-sending-limits))
- [Its own SMTP page](https://proton.me/support/smtp-submission)

### Purelymail

- Login: Full email address, and the mailbox or an app password.
- Server: `smtp.purelymail.com`, port 465, TLS.
- [Its own SMTP page](https://support.purelymail.com/support/solutions/articles/159000430778-server-settings-imap-smtp-pop3-and-managesieve-protocols)

### QQ Mail

- Login: Full email address and the 16-character authorization code.
- Server: `smtp.qq.com`, port 465, TLS.
- [Its own SMTP page](https://help.mail.qq.com/detail/0/1090)

### Rackspace Email

- Login: Full email address and mailbox password.
- Server: `secure.emailsrvr.com`, port 465, TLS.
- [Its own SMTP page](https://docs.rackspace.com/docs/rackspace-email-settings)

### Rediffmail Pro

- Login: Full email address and mailbox password.
- Server: `smtp.rediffmailpro.com`, port 465, TLS.
- [Its own SMTP page](https://support.rediffmailpro.com/article/pop-configuration-for-ms-outlook-365/)

### Runbox

- Login: Runbox username and password.
- Server: `mail.runbox.com`, port 465, TLS.
- [Its own SMTP page](https://help.runbox.com/email-program-settings/)

### Seznam Email

- Login: Full email address, and the password or an app password.
- Server: `smtp.seznam.cz`, port 465, TLS.
- [Its own SMTP page](https://o-seznam.cz/napoveda/email/mohlo-by-se-hodit/postovni-programy-a-aplikace/)

### Soverin

- Login: Full email address and mailbox password.
- Server: `smtp.soverin.net`, port 465, TLS.
- [Its own SMTP page](https://soverin.zammad.com/help/en-gb/12-email-apps-and-imap/38-imap-and-smtp-settings)

### STRATO

- Login: Full email address and mailbox password.
- Server: `smtp.strato.de`, port 465, TLS.
- [Its own SMTP page](https://www.strato.de/faq/mail/e-mailserver-adressen-ports-ssl-tls/)

### Tencent Exmail

- Login: Full email address, and the password or client authorization code.
- Server: `smtp.exmail.qq.com`, port 465, TLS.
- [Its own SMTP page](https://open.work.weixin.qq.com/help2/pc/19886)

### WEB.DE

- Login: Full email address and mailbox password.
- Server: `smtp.web.de`, port 587, STARTTLS.
- [Its own SMTP page](https://hilfe.web.de/pop-imap/imap/imap-serverdaten.html)

### Yahoo Mail

- Login: Full email address and an app password.
- Server: `smtp.mail.yahoo.com`, port 465, TLS.
- Yahoo limits sending and does not say where the limit is. ([source](https://help.yahoo.com/kb/SLN3353.html))
- [Its own SMTP page](https://help.yahoo.com/kb/SLN4075.html)

### Yandex Mail

- Login: Yandex username and an app password.
- Server: `smtp.yandex.com`, port 465, TLS.
- [Its own SMTP page](https://yandex.com/support/yandex-360/customers/mail/en/mail-clients/others)

### Zoho Mail

- Login: Full email address, and the password or an app password.
- Servers: paid organization `smtppro.zoho.com`, port 465, TLS; personal and free `smtp.zoho.com`, port 465, TLS.
- Bulk sending is not permitted. ([source](https://www.zoho.com/mail/help/adminconsole/rates-and-limits.html))
- [Its own SMTP page](https://www.zoho.com/mail/help/zoho-smtp.html)

### Zone.eu

- Login: Full email address, and the password or a device password.
- Server: `smtp.zone.eu`, port 465, TLS.
- [Its own SMTP page](https://help.zone.eu/en/kb/email-servers/)

### Axigen

- Login: Axigen account and password.
- Server: your own host, port 587, STARTTLS.
- [Its own SMTP page](https://www.axigen.com/documentation/securing-smtp-services-p47120604)

### cPanel hosted mail

- Login: Full email address and mailbox password.
- Server: your own host, port 465, TLS.
- Your host shows the server name under Connect Devices.
- [Its own SMTP page](https://docs.cpanel.net/cpanel/email/set-up-mail-client/)

### docker-mailserver

- Login: Full email address and mailbox password.
- Server: your own host, port 465, TLS.
- [Its own SMTP page](https://docker-mailserver.github.io/docker-mailserver/latest/config/security/understanding-the-ports/)

### Haraka

- Login: A user from your auth plugin.
- Server: your own host, port 465, TLS.
- Turn on the TLS listener and an auth plugin first.
- [Its own SMTP page](https://raw.githubusercontent.com/haraka/Haraka/master/docs/CoreConfig.md)

### iRedMail

- Login: Full email address and mailbox password.
- Server: your own host, port 587, STARTTLS.
- [Its own SMTP page](https://docs.iredmail.org/network.ports.html)

### Maddy

- Login: Full email address and mailbox password.
- Server: your own host, port 465, TLS.
- [Its own SMTP page](https://raw.githubusercontent.com/foxcpp/maddy/master/maddy.conf)

### Mail-in-a-Box

- Login: Full email address and mailbox password.
- Server: your own host, port 465, TLS.
- [Its own SMTP page](https://raw.githubusercontent.com/mail-in-a-box/mailinabox/main/management/templates/mail-guide.html)

### mailcow

- Login: Full email address and mailbox password.
- Server: your own host, port 587, STARTTLS.
- [Its own SMTP page](https://docs.mailcow.email/client/client-manual/)

### Mailu

- Login: Full email address and an authentication token.
- Server: your own host, port 465, TLS.
- [Its own SMTP page](https://raw.githubusercontent.com/Mailu/Mailu/master/docs/configuration.rst)

### Microsoft Exchange Server

- Login: Exchange mailbox login.
- Server: your own host, port 587, STARTTLS.
- [Its own SMTP page](https://learn.microsoft.com/en-us/exchange/clients/pop3-and-imap4/configure-authenticated-smtp)

### Mox

- Login: Full email address and mailbox password.
- Server: your own host, port 465, TLS.
- [Its own SMTP page](https://www.xmox.nl/config/)

### Postal

- Login: Any username, and an SMTP credential as the password.
- Server: your own host, port 25, STARTTLS.
- Turn on SMTP TLS in Postal first: it is off by default. Cloudflare Workers cannot use port 25.
- [Its own SMTP page](https://docs.postalserver.io/features/smtp-tls/)

### Poste.io

- Login: Full email address and mailbox password.
- Server: your own host, port 465, TLS.
- [Its own SMTP page](https://www.poste.io/doc/client-settings)

### Stalwart

- Login: Full email address, and the password or an app password.
- Server: your own host, port 465, TLS.
- [Its own SMTP page](https://stalw.art/docs/server/clients/)

### Zimbra

- Login: Zimbra account and password.
- Server: your own host, port 465, TLS.
- [Its own SMTP page](https://wiki.zimbra.com/wiki/Ports)
