# Sign in with Microsoft or Google

commonMail and commonCalendar can connect Microsoft and Google accounts through the provider’s own sign-in page. You sign in in your browser, so commonplace never sees your password.

Both providers require every app to identify itself with an **application ID**. Where commonplace doesn’t include one, someone in your organization can create one for free and give it to everyone. The ID isn’t secret.

> [!NOTE]
> You only need this for Outlook and Microsoft 365 mail, for Google Calendar with changes in both directions, or to use Gmail without an app password. Other accounts connect with an address and password.

## Create an ID with Microsoft

1. Open the [Microsoft Entra admin center](https://entra.microsoft.com) and go to **App registrations → New registration**.
2. Enter a name, such as *commonplace*, and choose which accounts can use it.
3. Under **Redirect URI**, choose **Public client/native** and enter `http://localhost`.
4. Under **API permissions**, add the delegated permissions `IMAP.AccessAsUser.All` and `SMTP.Send` for Office 365 Exchange Online.
5. Copy the **Application (client) ID**.

If your company requires it, an administrator approves the app once for everyone.

## Create an ID with Google

1. Open the [Google Cloud console](https://console.cloud.google.com), create a project, and turn on the Gmail API and the Google Calendar API.
2. Set up the consent screen. With Google Workspace, choose **Internal**, so that Google doesn’t need to review the app.
3. Under **Credentials**, create an OAuth client ID of the type **Desktop app**.
4. Copy the client ID and the client secret.

## Use the ID

The first time you choose Microsoft or Google, commonplace asks for the ID if it doesn’t have one. It’s kept on your computer and used for both mail and calendars.

## What commonplace keeps

The provider gives commonplace a token that opens your mail or calendar, and nothing else. It’s stored in this computer’s keychain and never shared, not even with people who have the mailbox or calendar. To take it back, disconnect the account in commonplace, or remove the app in your Microsoft or Google account.

## Company sign-in for an organization

An organization can also ask its members to confirm that they still have a company account. That is separate and has its own ID. See [Organizations](organizations.md#sign-in-with-a-company-account).
