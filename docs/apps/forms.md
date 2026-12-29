# commonForms

commonForms collects responses from people who don’t need to see each other’s answers. Each response is encrypted for the people who can edit the form, so nobody else can read it.

## Create a form

Choose **New → Form**, name it, and choose **Add question**. Each question has a type, optional help text, and a **Required** setting.

| Question type | The person |
|---|---|
| Short answer | Types a line |
| Paragraph | Types as much as they need |
| Multiple choice | Selects one option |
| Checkboxes | Selects any number of options |
| Dropdown | Selects one from a list |
| Linear scale | Picks a number, with a label at each end |
| Rating | Gives a number of stars |
| Ranking | Puts options in order |
| Grid | Picks an answer in each row |
| Number | Enters a number, with a minimum and maximum if you set them |
| Email | Enters an address, checked for typing mistakes |
| Date | Picks a day |
| Time | Picks a time |
| File upload | Attaches up to 5 files of 25 MB each |

### Pages and branches

**New page** splits a long form into pages. People can go back and change an answer.

**Show only if…** shows a question or a page only after certain answers to an earlier multiple choice, checkbox or dropdown question. A hidden question is skipped, even if it’s required, and its answer isn’t sent.

**Preview** shows the form as others see it. Responses can’t be submitted from there.

## Collect responses

1. Choose **Share** and select **Collect responses**.
2. Send the link. Each person needs commonplace, and sees only their own responses. For anyone else, use a [browser link](#people-without-commonplace).
3. Open **Responses** to read them, one at a time or together.

### People without commonplace

In the same dialog, choose **Answer in a browser** and create a [browser link](../guide/browser-links.md#forms). Anyone with the link can fill in the form on a computer or phone. Their responses appear under the name you gave the link. File questions are skipped in a browser, because attaching files needs commonplace.

Turn off **Accepting responses** when you’re done.

### When responses arrive

commonplace has no server that receives them. A response travels to you when you and the sender are online at the same time. If an [always-on computer](../guide/always-on.md) keeps the form, it holds responses until you’re back. The form tells each person which of these applies.

## Send responses to a table

Under **Responses**, choose **Save to a table**. commonplace creates a table with a column for each question and adds new responses while it’s open on your computer. The table is private to you until you share it.

To do more with a response, such as create a task, use an [automation](../guide/automations.md).

## Who can see what

| Role | Questions | Responses |
|---|---|---|
| Can answer | Yes | Only their own |
| Can view or comment | Yes | None |
| Can edit | Yes, and can change them | All |

## Limits

By default, commonplace accepts up to 20 responses from one person to one form. Change this in **Settings → Limits on others**. One response can be up to 256 KB, not counting attached files. Files stay in the sender’s Drive, in the folder *Sent with forms*, and are shared with the people who can read the response.

## Files

Responses export as `.csv`, with one row for each.
