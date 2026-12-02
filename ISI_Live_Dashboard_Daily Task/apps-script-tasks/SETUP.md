# Personal task dashboard — existing iSteel Cloudflare Pages site

New files only. No existing iSteel app files changed.

## Paths
- web/tasks/index.html and updates.js: dashboard at /tasks/.
- functions/task-api/request.js: Pages Function at /task-api/request.
- apps-script-tasks/Code.gs: backend reference matching the supplied task tracker script; do not paste over the main iSteel Apps Script project.

The original Tasks spreadsheet remains the source of truth. The browser does not call Google directly; Cloudflare calls Apps Script server-to-server.

## Apply
Upload the contents of this overlay to the ROOT of deliveryatkh-max/isteel-app, preserving web/, functions/, apps-script-tasks/. If using the patch instead, run git apply task-dashboard.patch from the repo root. Commit and push. Existing Cloudflare Pages deployment should serve web/ and include root functions/. Keep current build settings.

In Cloudflare Pages > isteel-app > Settings > Variables and Secrets, add Production secrets:

TASK_GAS_URL = https://script.google.com/macros/s/AKfycbwUvmypLUlBCrWHdJdUMr7RlUQNqrCC6-TP7OZ2FeXWE1Dij-1jSNRwQDCq9E7mEcxA7g/exec
TASK_GAS_SECRET = same value as API_SECRET in your TASK TRACKER Apps Script properties
TASK_APP_PASSWORD = choose the dashboard password

Optional AI rewriting:
TASK_OPENAI_API_KEY = your API key
TASK_OPENAI_MODEL = model ID available in your API account

Add the same secrets to Preview only if testing a preview deployment. Redeploy after adding secrets. Do not send secrets in chat or commit them to GitHub.

The existing tracker Apps Script already supports doPost list/saveUpdate. Its properties must contain SPREADSHEET_ID, API_SECRET and PHOTO_FOLDER_ID (photos only). Keep execution as the account authorized for the tracker. The deployment must permit server-to-server access (Anyone) since the code verifies API_SECRET; if organization policy prevents that, an OAuth integration is needed. Dashboard doGet is not used for this Cloudflare version.

After deployment, open https://isteel-app.pages.dev/tasks/ if that is still your current Pages domain. This is an expected path, NOT a verified deployed URL. Enter TASK_APP_PASSWORD. Future task changes from ChatGPT become visible after saving to Google Sheets and the next 60-second refresh.

The tool has its own password; this change does not reuse or change the existing iSteel SSO/role system. It holds no task data in the public HTML. Keep the password private. No iSteel home menu tile was added; bookmark /tasks/ initially.

## Features and limitations
- Live task list, filters and automatic 60-second refresh (pauses while task dialogs are open).
- Task updates, reviewed simple-English remarks and up to 3 photos (2 MB each).
- Original/reviewed notes and photo links retained in Progress Updates.
- Email follow-up draft with formatted table. User sends the email in their mail app.
- AI text rewriting is optional and separate from the ChatGPT subscription. Photos are not sent for AI analysis.
- Existing reminder and applications are unaffected. Progress Updates/Drive writes are not transactional; inspect Check required records before retrying partial failures.
- New task/meeting/note creation from the dashboard is not in this particular build; existing Google Sheet and chat entry continue to work.

## Verify after deployment
1. Open /tasks/, sign in and confirm live IDs load.
2. Change a test row in the tracker; confirm refresh within 60 seconds while the page is visible with no dialog open.
3. Update a disposable test task with a photo; verify the task row and Progress Updates in Google Sheets.
4. Confirm /fuel/, /stock-count/ and other existing applications still open.

Local checks passed: syntax, authentication, origin restriction, server-only secret injection, optional rewrite handling. Real deployment and Google Sheets/Drive writes still need live testing.
