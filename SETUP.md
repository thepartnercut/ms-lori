# Ms Lori's Daily Questions: going live

This takes about 15 minutes. Do parts 1 to 3 once, on a computer. Part 4 is on Mom's iPhone.

First, download three files from the Claude thread: **index.html**, **icon.png** and **Code.gs**.

## 1. Put the app online with GitHub Pages (about 5 minutes, free)

You'll do this on github.com, signed in as **thepartnercut**.

1. Click the **+** at the top right, then **New repository**.
2. For **Repository name**, type `ms-lori`. Choose **Public** (free GitHub Pages needs a public repository). Leave everything else as it is and click **Create repository**.
   Nothing private goes in this repository. The private part, the web address of your Google script, is only ever in Mom's link and your admin link.
3. On the next page, click **uploading an existing file**. Drag **index.html** and **icon.png** onto the page, then click **Commit changes**.
4. Click **Settings** at the top of the repository, then **Pages** in the left menu.
5. Under **Build and deployment**, set **Source** to **Deploy from a branch**. Set **Branch** to **main** and the folder to **/ (root)**, then click **Save**.
6. Wait about a minute and refresh the page. It will say **Your site is live at https://thepartnercut.github.io/ms-lori/**. That's the app's address.

If you'd rather I do steps 1 to 6, say "go ahead with GitHub". I'll create the repository and upload the files. You'd then only flip it to Public and do step 5.

Other ways to host it, if you'd rather not use GitHub:
- **Cloudflare Pages** (you already use Cloudflare for thepartnercut.com): go to Workers & Pages, then Create, then Pages, then **Upload assets**. Drop in a folder with index.html and icon.png.
- **Netlify Drop**: go to app.netlify.com/drop and drag in the same folder. You'll need a free account to keep the site.

With either of these, use that site's address wherever these steps say `https://thepartnercut.github.io/ms-lori/`. Each fix I make later means uploading the folder again.

## 2. Connect your Google Drive (about 5 minutes)

1. Go to **script.google.com**, signed in to the Google account where the recordings should go, and click **New project**.
2. Delete the sample code. Open **Code.gs** in a text editor, copy all of it, paste it in, and click the save icon. Name the project "Ms Lori" when it asks.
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

Each answer is its own file in **Ms Lori Recordings / Recordings**, named like `2026-12-17_q014_sight-words_t1.m4a`: the day, the question number, the topic, and the take. If she redoes an answer, both tries are kept, and the higher take number is the newer one. A `.json` file with the same name holds the full question text.

## If something goes wrong

- **The setup screen says it couldn't connect:** in Apps Script, go to Deploy, then **Manage deployments**, and check that "Who has access" is **Anyone**.
- **Mom sees "The microphone needs a yes":** follow the steps on that screen. It's the same as part 4, step 3.
- **The app asks for setup on Mom's phone:** open her link again from the text or email.
- **Claude updates Code.gs:** paste in the new code and save. Then go to Deploy, **Manage deployments**, click the pencil icon, set Version to **New version**, and click **Deploy**. The links stay the same.
- **Claude updates index.html:** on GitHub, open the repository, click **Add file**, then **Upload files**, drop in the new file, and click **Commit changes**. It goes live in about a minute.
