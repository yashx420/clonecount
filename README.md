# CloneCount

**Get your GitHub photocopied.** Type a GitHub username and get a bill: every public project on the account, checked against the projects everybody builds, with the number of copies of each that are already on GitHub.

![The CloneCount page: a photocopy-shop signboard, a copier control panel with a username field and a START key, and a printed bill that lists a student's projects with a copy count and a stamp beside each](docs/screenshot.jpg)

There is no server, no login and no AI model, and nothing to pay for. The site is static files. The visitor's own browser asks GitHub's public API for the data.

Live site: https://yashx420.github.io/clonecount/

## What a visitor gets

- **A bill.** One line per project, such as `todo-app · 4,16,822 copies · DUPLICATE`. Forks, profile READMEs, portfolios and coursework are set aside and not counted either way.
- **Renamed copies are caught.** For 17 course projects the site knows which file names their copies share. A StudyNotion renamed "LearnSphere-LMS" is still stamped CERTIFIED TRUE COPY. It compares file names only and never reads code.
- **Building on a project is not copying it.** A repo that contains a course project but has more than twice the code of a typical copy is marked LOOKS FAMILIAR, with the numbers, and gets advice on showing which part is its own.
- **A fix list for every match.** Hand-written and specific to the project: what to add to a Netflix-GPT or a fake-news classifier so it stops being the same as the other few thousand.
- **A stamp for original work.** A repo that matches nothing and has at least 10 commits spread over at least 7 days can claim an "ORIGINAL · SEEN & VERIFIED" badge for its README. The badge links back to the checker, which runs the check again for whoever clicks it.
- **A rate card** of the most-copied projects, with a box to check a name before you start building.
- **Blank paper.** 13 project ideas that almost nobody has built (each had under 20 repos on GitHub when counted), with public data to start from and a count you can re-run on the page.
- **The bill as an image**, for sharing.

![A bill beside a pink job sheet that names the course project a renamed repo was copied from, lists the matching files and gives a fix list](docs/bill.jpg)

![A verification slip with six passed checks, a round green ORIGINAL stamp and the README badge it produces](docs/stamp.jpg)

## Run it

You need Node 18 or newer. There are no dependencies to install.

```bash
npm start
```

Then open `http://localhost:4173`. The page shows a made-up "specimen" customer until you scan a real username.

To get a single file that opens with a double-click instead:

```bash
npm run bundle
```

That writes `dist/clonecount.html`.

## Put it online (GitHub Pages, free)

1. Create a public repository on GitHub and push this folder to its `main` branch.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. The "Deploy site" workflow runs on every push to `main` and publishes the site at `https://<your-username>.github.io/<your-repo>/`.

The "Refresh data" workflow then keeps the numbers current without any help: it recounts every name each week and rebuilds the file signatures each month, commits the new data files and publishes again. It uses the token GitHub gives every workflow run, so there is no secret to configure. You can also start it by hand from the **Actions** tab.

## How it works

**Names.** `data/catalog.json` is a hand-written list of 204 projects that get rebuilt constantly: 38 course projects (StudyNotion, DevTinder, NetflixGPT, Wanderlust ...), 78 final-year staples (fake news detection, library management system ...) and 88 starters and clones. Each has match patterns for repo names and one GitHub search that counts the public repos carrying the name. Patterns are tested against names that must match and names that must not: "Machine-Learning" is not an e-learning platform, and "todo-crdt-sync" is not a to-do app.

**Files.** For course projects, `scripts/refresh.mjs` finds the top-starred repos with the project's name and keeps the file names that at least half of them share, that fewer than 4% of unrelated repos contain, and that are not part of a framework's starter template. That list is the project's signature. A repo holding more than 55% of a signature (by weight, and at least 6 files) is that project, whatever it is called. The script also records how many code files a typical copy has, which is how the site tells "copied it" from "built on it".

**Datasets.** 44 stock files, such as `tmdb_5000_movies.csv`, give a tutorial away on their own.

**Everything else** gets a live name search. A name shared by 300 or more other repos is called a crowded name. It is not counted as a copy.

**The scan itself** costs one GitHub search to list an account's repos and up to eight more for names that are not on the list. File listings come from jsDelivr's public API, which does not use GitHub's allowance. The stamp check reads commit history with two more GitHub requests.

## How accurate is it?

Every time the signatures are rebuilt, `scripts/check.mjs` tests the file check on repos the signatures were not built from, with the repo names hidden. The last run (3 December 2026):

| Test set | Repos | Result |
| --- | --- | --- |
| Recently updated repos that carry one of the 17 course names | 388 | 270 recognised from file names alone (70%), and 27 more marked as partly matching |
| Repos found by unrelated searches (e-commerce, dashboards, ML notebooks, framework names) | 371 | 0 called a copy, 1 said to contain a course project |

The one repo flagged in the second row does contain a course project: it is a travel app that started from Wanderlust and has grown to four times the size. Most of the repos missed in the first row are empty shells, a front end without its back end, or independent builds that only share the name.

One thing the check showed that we did not expect: copies are almost all the same size. Of the 270 recognised copies, 164 have a code-file count within 10% of the median copy of that project, and only 4 have more than twice as many.

What it cannot tell you:

- It reads the names of repos and files, not code. A match means the idea and the layout are common. It does not mean anyone cheated, and a clean bill does not mean the work is good.
- Counts are worldwide and rough. A name search includes half-finished attempts and unrelated repos that share the words, and GitHub's search also matches word prefixes. A few names cannot be counted honestly for that reason ("food-del" would also count every "food-delivery"), and those show no count.
- Only 17 of the 38 course projects have a file signature. The other 21 did not yield enough distinctive file names and are matched by name alone.
- The 40 most recently pushed repos on an account get the file check; older ones are checked by name only. A repo over 50 MB needs GitHub's own, scarcer, listing API, so at most four of those are checked per scan.

## GitHub's limits

Without a token GitHub allows one network address 10 searches a minute and 60 other requests an hour. A scan needs between 1 and 9 searches, so on shared hostel Wi-Fi the allowance can run out. The page then waits and starts again by itself when the minute is up. A visitor can also paste a GitHub token of their own under "Fine print". It needs no permissions, is kept for that browser tab only, and is sent only to `api.github.com`.

## Add a project to the list

Add an entry to `data/catalog.json`:

```json
{
  "id": "hostel-management",
  "title": "Hostel management system",
  "kind": "classic",
  "q": "hostel management system",
  "names": ["hostel management", "hostel system", "mess management"],
  "family": "management-system"
}
```

- `kind` is `course`, `classic` (a final-year staple) or `starter`. A `course` entry also needs `origin`, the course it comes from.
- `q` is the GitHub name search behind the count.
- `names` are the patterns matched against repo names. All the words must appear; `a|b` means either word; a leading `=` means the name must be exactly these words once filler such as "app", "project" or "react" is removed.
- `family` picks the shared fix list. `tips` adds fixes that apply to this project only.
- `fp` lists the searches used to find reference repos for a file signature. Leave it out for a project that is matched by name only.

Then count it and run the tests:

```bash
npm run refresh
```

```bash
npm test
```

`npm run refresh:all` also rebuilds the file signatures and measures them again. That fetches a few thousand file listings and takes around half an hour. Set `GITHUB_TOKEN` in the environment to raise GitHub's search allowance while it runs.

## What is in the folder

```text
index.html               the page
assets/engine.js         name matching, file signatures, verdicts (no network, no DOM; shared with the scripts)
assets/github.js         the GitHub and jsDelivr client
assets/app.js            the page's behaviour
assets/stamp.js          rubber stamps, the README badge, the bill image
assets/styles.css        the look
data/catalog.json        known projects, fix lists, giveaway files (hand-written)
data/ideas.json          the "Blank paper" ideas (hand-written)
data/counts.json         copies per name (generated weekly)
data/fingerprints.json   file signatures (generated monthly)
data/accuracy.json       the last accuracy check (generated)
data/specimen.json       the made-up customer shown before a scan (generated)
scripts/refresh.mjs      recount names, rebuild signatures
scripts/check.mjs        measure the file check on held-out repos
scripts/selftest.mjs     offline tests (npm test)
scripts/specimen.mjs     rebuild the specimen customer and badge.svg
scripts/bundle.mjs       pack the site into one HTML file
scripts/serve.mjs        the local server behind npm start
.github/workflows/       deploy on push; weekly and monthly data refresh
```

## Privacy

The site has no backend and no analytics. A scan sends requests from the visitor's browser to `api.github.com` and `data.jsdelivr.com`, and the page loads its typefaces from Google Fonts. The last five bills are kept in that browser's local storage so a reload does not spend GitHub's allowance again.

## Credits

CloneCount is not affiliated with GitHub or with any course or creator named in it. Course names are used only to say which project a repo resembles. The courses are worth taking; the trouble starts when the course project is the only project.

MIT licence. See `LICENSE`.
