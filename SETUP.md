# Ms Lori's Daily Questions: going live

This takes about 10 minutes. Do parts 1 to 3 once, on a computer. Part 4 is on Mom's iPhone. Part 5 turns on automatic text transcripts (about 5 minutes, on a computer).

You'll need the **Code.gs** file from the Claude thread for part 2.

## 1. Turn on the app's web address (2 minutes)

The app is already uploaded to github.com/thepartnercut/ms-lori. GitHub only lets the owner do these two switches.

1. Open **github.com/thepartnercut/ms-lori** and click **Settings**. Scroll to the bottom (**Danger Zone**), click **Change visibility**, choose **Make public**, and confirm.
   Free GitHub Pages needs a public repository. Nothing private is in it. The private part, the web address of your Google script, is only ever in Mom's link and your admin link.
2. Still in **Settings**, click **Pages** in the left menu. Under **Build and deployment**, set **Source** to **Deploy from a branch**. Set **Branch** to **main** and the folder to **/ (root)**, then click **Save**.
3. Wait about a minute and refresh. It will say **Your site is live at https://thepartnercut.github.io/ms-lori/**. Tell Claude when it's done, and Claude will check it.

From then on, Claude pushes any fixes straight to GitHub, so you never re-upload anything.

## 2. Connect your Google Drive (about 5 minutes)

1. Go to **script.google.com**, signed in to the Google account where the recordings should go, and click **New project**.
2. Delete the sample code (the `function myFunction() {}` lines) so the page is empty. Open **https://raw.githubusercontent.com/thepartnercut/ms-lori/main/Code.gs**, press **Cmd+A** then **Cmd+C** (Ctrl on Windows), paste it into the empty page, and click the save icon. Name the project "Ms Lori" when it asks. Check that `myFunction` is gone: the menu next to **Run** should list **setup**.
3. In the menu next to **Run** at the top, pick **setup**, then click **Run**.
4. Google will ask for permission. Click **Review permissions** and choose your account. Then click **Advanced**, **Go to Ms Lori (unsafe)**, and **Allow**. You see "unsafe" only because this is your own private script and Google hasn't reviewed it. It only touches the folder it creates.
5. When the log at the bottom says **All set**, the Drive folder **Ms Lori Recordings** has been created. Her answers go into its **Recordings** folder. There's also a small **App log** file the app uses to remember where she left off. You never need to open it.
6. Click the blue **Deploy** button, then **New deployment**. Click the gear icon next to "Select type" and choose **Web app**. Set:
   - Execute as: **Me**
   - Who has access: **Anyone**
7. Click **Deploy**. If it asks for permission again, allow it the same way. Copy the **Web app URL**, which ends in `/exec`.

"Anyone" means anyone who has that long, secret URL. It's what lets Mom record without signing in to anything. Don't post it anywhere.

## 3. Make Mom's link (1 minute)

1. Open **https://thepartnercut.github.io/ms-lori/**. With nothing after the address, it shows a setup screen.
2. Paste the Web app URL and click **Check it**. It should say **It works**.
3. You'll get two links:
   - **Mom's link**: send this to her phone, by text or email.
   - **Your admin link**: bookmark this. It shows the days she recorded, lets you play any answer, and lists skipped and upcoming questions.

The 100 questions are built into the app, so there's nothing to manage. At 5 a day, that's about 20 weeks. Ask Claude if you want questions added or changed.

## 4. On Mom's iPhone (about 3 minutes, best done together)

1. Open her link from the text or email. It must open in **Safari**. If it opens somewhere else, copy the link and paste it into Safari.
2. Tap **Start**, then **Record my answer**. When Safari asks about the microphone, tap **Allow**. Say a few words and tap **Done**.
3. So it never asks again: tap the **aA** (or page) button next to the address, then **Website Settings**, and set **Microphone** to **Allow**.
4. Tap the **Share** button, then **Add to Home Screen**. If you see an **Open as Web App** switch, **turn it OFF**, then tap **Add**.
   This matters. In web app mode, iPhones have known bugs where the microphone stops working after the app is reopened. With the switch off, the icon opens in Safari, where recording is reliable.
5. Close Safari, then open the app from the new home-screen icon. Make sure it shows **Today: 1 of 5 answered**.
6. On your own phone or computer, open your admin link. The test answer should be there with a **Play** button, and it should also be in Drive under **Ms Lori Recordings / Recordings**.

If she can't hear the question being read aloud, turn up the volume and make sure the phone isn't on silent.

## 5. Turn on text transcripts (about 5 minutes, on a computer)

After this, every answer Mom records gets a text file with the same name right beside it in **Ms Lori Recordings / Recordings**, usually within 5 minutes. For example, `2026-12-17_q014_sight-words_t1.m4a` gets `2026-12-17_q014_sight-words_t1.txt`. Her earlier answers are done too. It uses Google's Gemini AI on its free plan, so it costs nothing, and there's nothing to install.

**A. Get a free Gemini key (2 minutes)**

1. Open **https://aistudio.google.com/apikey**. Sign in with the same Google account as the recordings.
2. If it's your first time, tick the box to accept the terms and click **Continue** (or **I accept**). Close any welcome tour.
3. Click **Create API key**. If it asks you to pick a project, choose the one it suggests (or **Create project**), then click **Create key**.
4. Click the copy icon next to the new key. It's a long string of letters and numbers. Don't share it or post it anywhere.

**B. Put the new code in your script (3 minutes)**

1. Open **script.google.com** and click your **Ms Lori** project.
2. In a new tab, open **https://raw.githubusercontent.com/thepartnercut/ms-lori/main/Code.gs**. Press **Cmd+A**, then **Cmd+C** (Ctrl on Windows).
3. Go back to the script tab. Click anywhere in the code, press **Cmd+A**, then **Delete**, so the page is completely empty. Then press **Cmd+V** to paste.
4. Near the top, find this line:
   `const GEMINI_API_KEY = '';`
   Click between the two quote marks and paste your key there (**Cmd+V**). It should look like `const GEMINI_API_KEY = 'AIza...your key...';` with the quote marks still on both sides.
5. Click the save icon (or **Cmd+S**).
6. In the menu next to **Run** at the top, pick **setup**, then click **Run**.
7. Google asks for permission again, because the script now also talks to Gemini and runs on a timer. Click **Review permissions**, choose your account, click **Advanced**, **Go to Ms Lori (unsafe)**, then **Allow** (tick **Select all** first if you see checkboxes).
8. Read the log at the bottom. It should say **Transcription works** and show the first words of one of her answers. If there are no recordings yet, it says **Transcripts are ON**. If it says anything else, copy the message to Claude.

You don't need to deploy again: Mom's link and your admin link keep working as they are.

**Good to know**

- The free plan allows plenty for 5 answers a day. On the free plan, Google may use what's sent to improve its products. If you'd rather it didn't, turn on billing for the key in AI Studio. That would cost roughly $1 a month or less at her pace.
- You can see what happened to each answer in the **App log** sheet, in the **Transcript** column: a link to the text file, or a note if something went wrong. If Gemini is busy, it simply tries again 5 minutes later.
- To transcribe right away instead of waiting for the timer, pick **transcribeNow** next to **Run** and click **Run**.
- If you ever paste a newer Code.gs from Claude, you can leave the key line empty. The key is remembered.

## How it works for Mom

- She taps the icon, then **Start**. The question appears in big text and is read aloud. **Read it to me again** repeats it.
- She taps the red **Record my answer** button and talks. The question stays on the screen the whole time. She taps **Done** when she's finished.
- After each answer she can tap **Listen**, **Redo it** (the first try is kept too), or **Next question**.
- **Skip this one for now** moves a question to the back of the line, so it comes back after the others.
- After 5 answers it says "See you tomorrow!" She can still tap **Keep going**.
- If she misses a day, the app picks up at the next unanswered question.
- If the internet is down, her answers wait safely on the phone and send on their own later.
- If she leaves the app or takes a call while recording, what she'd said so far is saved.
- Recordings stop on their own at 30 minutes.

## Where the files end up

Each answer is its own file in **Ms Lori Recordings / Recordings**, named like `2026-12-17_q014_sight-words_t1.m4a`: the day, the question number, the topic, and the take. If she redoes an answer, both tries are kept, and the higher take number is the newer one. A `.json` file with the same name holds the full question text. Once part 5 is done, a `.txt` file with the same name holds the question and a word-for-word transcript of her answer (minus the "um"s).

## If something goes wrong

- **The setup screen says it couldn't connect:** in Apps Script, go to Deploy, then **Manage deployments**, and check that "Who has access" is **Anyone**.
- **Mom sees "The microphone needs a yes":** follow the steps on that screen. It's the same as part 4, step 3.
- **The app asks for setup on Mom's phone:** open her link again from the text or email.
- **A transcript is missing after 15 minutes:** open the **App log** sheet and look at the **Transcript notes** column for that answer, or run **transcribeNow** and read the log. Send Claude the message.
- **Claude updates Code.gs:** paste in the new code and save. Then go to Deploy, **Manage deployments**, click the pencil icon, set Version to **New version**, and click **Deploy**. The links stay the same.
- **Claude updates the app:** nothing to do. The fix goes live on its own about a minute later.
