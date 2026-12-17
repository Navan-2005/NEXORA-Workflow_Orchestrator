# Nexora: a workflow automation app

Nexora is a small tool in plain JavaScript. You build a workflow from blocks on a canvas, connect the blocks, and run the workflow.
n8n inspired it. It does not use n8n code. See "Benefits of Nexora compared with n8n" for the points where it does better.

- `server/`: Express API with Postgres storage and the run engine.
- `client/`: React app (Vite) with the canvas editor.

## What the app can do

- Sign up and sign in. Each user sees only their own workflows.
- Create, open, save, rename and delete workflows.
- Edit a workflow on a canvas: add blocks, move them, connect them, set the settings of each block, delete blocks.
- Run a workflow and see the output of each block.
- Run a workflow **from any block** (Run from here), and **pin** the output of a block so the block does not run again in test runs.
- Create and edit block types in a **Blocks** tab: copy a built-in block, or write a new **function block** in JavaScript.
- Save credentials once on the **Credentials** page (top menu), or from inside a block. They are encrypted in the database and every block in any of your workflows can use them. Types: GitHub token, Azure DevOps PAT, API token (Bearer), Basic auth, custom header and SMTP. See "Credentials".
- Use a **Workflow** block to run another workflow inside a workflow.
- Use a **Loop** block to repeat blocks.

## Requirements

- Node.js 20 or newer (tested with Node 26).
- `pnpm`. Always use `pnpm`, not `npm`.
- A Postgres database.

## Quick start

### 1. Server

```
cd server
pnpm install --ignore-workspace
copy .env.example .env
```

Edit `.env` (see "Environment variables" below). Then:

```
pnpm dev
```

The server listens on port 3000 unless `PORT` is set. On start, it creates the tables and adds the built-in blocks.

### 2. Client

```
cd client
pnpm install --ignore-workspace
pnpm dev
```

Open `http://localhost:5174`. The client sends `/api` requests to `http://localhost:3000`.
To use another API address, set `VITE_API_URL`.

Note: use `--ignore-workspace` because this folder can be inside the n8n monorepo, where `workspace:` dependencies cause install errors.

## Environment variables (`server/.env`)

| Variable | Use |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. |
| `JWT_SECRET` | Secret for the login token. Use a long random value. |
| `JWT_EXPIRES_IN` | Token lifetime, for example `7d`. |
| `PORT` | Server port. Default is 3000. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Fallback mail settings for the Send Email block when it has no saved credential. |
| `EMAILJS_PUBLIC_KEY`, `EMAILJS_PRIVATE_KEY` | Optional keys for the EmailJS block. |
| `CREDENTIALS_KEY` | **Required for saved credentials.** 64 hex characters. It encrypts the credentials in the database. If you change it, saved credentials cannot be read. Create one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `ALLOW_PRIVATE_SMTP` | Set to `true` in development only, to let a credential use a private host such as `localhost`. |
| `WEBHOOK_SECRET` | Optional. It makes the secret part of each webhook URL. If it is not set, `JWT_SECRET` is used. If you change it, all webhook URLs change. |
| `AUTOMATIC_RUN_TIMEOUT_MS` | Optional. The time limit of a run that starts by itself. Default: 300000 (5 minutes). |

Never commit `.env`. Pass secrets as environment variables.

The server scripts run Node with `--use-system-ca`. This lets Node trust the certificates of a company proxy. Without it, outgoing requests can fail with "fetch failed".

## Folder structure

```
nexora/   (the project folder; it is still named `auto/` on disk, and you can rename it)
  server/
    index.js            Starts Express, the DB setup and the API
    auth/               JWT helpers and the login middleware
    controllers/        Request logic (auth, workflows, blocks, execution)
    routes/             URL routes that call the controllers
    db/                 Postgres pool, schema.sql, init.js (creates tables, seeds blocks)
    engine/             The run engine and the built-in blocks
      index.js          Runs a workflow, sub-workflows and loops
      nodes.js          Code of each built-in block, and custom block code runner
      blocks.js         Reads and seeds the block definitions
      expressions.js    The {{ $json.field }} templates
      nodeDefinitions.json   Definitions of the built-in blocks
  client/
    src/App.jsx         Routes
    src/app/api/        Calls to the server
    src/app/views/      Pages (sign in, workflows, editor, blocks)
    src/app/components/ UI parts (canvas, block editor, forms)
    src/app/stores/     Auth and block type context
    src/main.css        All styles
```

## API

All routes start with `/api`. All routes except `register` and `login` need the login token.

| Route | Use |
| --- | --- |
| `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | Accounts. |
| `GET /workflows`, `POST /workflows`, `GET /workflows/:id`, `PATCH /workflows/:id`, `DELETE /workflows/:id` | Workflow list, create, open, save and delete. |
| `POST /workflows/:id/execute` | Runs the graph that the editor sends. Optional `startNodeId` runs from one block. Optional `dryRun` returns the plan only. |
| `GET /workflows/:id/executions/latest` | The last saved editor run of a workflow. |
| `GET /workflows/:id/executions` | The last 20 runs that started by themselves (webhook or schedule). |
| `GET /workflows/:id/history` | All stored runs, newest first. Filters: `mode` (`all`, `automatic`, `webhook`, `schedule`, `manual`), `status` (`success`, `error`), `limit` (up to 50) and `before` (a run id, to load the next page). |
| `GET /workflows/:id/executions/:runId`, `DELETE /workflows/:id/executions/:runId` | Open or delete one stored run. |
| `DELETE /workflows/:id/history` | Delete all stored runs. The last editor run stays. |
| `GET /workflows/:id/triggers` | The Webhook and Schedule blocks of a workflow, with the webhook paths. |
| `POST /workflows/:id/activate`, `POST /workflows/:id/deactivate` | Turn automatic start on or off. |
| `POST /workflows/import` | Create an inactive workflow from an exported file. |
| `POST/GET/DELETE /workflows/:id/webhook-test/:nodeId` | Start, check and stop "Listen for test event" for a Webhook block. |
| `ALL /hook/:token` | **Public, no login.** The webhook URL (the token, or the custom path). It answers `202` and runs the workflow in the background, or waits and returns the last block output (Respond setting). |
| `ALL /hook-test/:token` | **Public, no login.** The test URL. It works only while the editor listens, and it stores one request. |
| `PUT /workflows/:id/pins/:nodeId`, `DELETE /workflows/:id/pins/:nodeId` | Pin the output of a block (from the last run, or from the data in the body), or remove the pin. |
| `GET/POST /credentials`, `PUT/DELETE /credentials/:id` | Saved credentials. The secret values never go back to the browser. |
| `GET /node-types` | The block definitions for the palette and settings panel. |
| `GET/POST /blocks`, `PUT/DELETE /blocks/:type` | Manage block definitions. |

## Data model (Postgres)

- `users`: email and password hash (bcrypt).
- `workflows`: `name`, `data` (JSON with `nodes` and `edges`), `pin_data` (pinned outputs) and `active`, linked to a user.
- `block_definitions`: one row for each block type: label, colour, inputs, outputs, default settings, setting fields, `builtin` flag and custom `code`.
- `credentials`: saved credentials of a user. The data is encrypted with AES-256-GCM.
- `executions`: the last 5 editor runs and the last 200 automatic runs of each workflow (the `mode` column is `manual`, `webhook` or `schedule`), with the result of each block and `workflow_snapshot` (the blocks and connections as they were during the run).

## Blocks

Built-in blocks (added from `nodeDefinitions.json` when the server starts):

| Block | What it does |
| --- | --- |
| Manual Trigger | Starts a workflow with one empty item. |
| Webhook | Starts a workflow from a web request. In the editor it outputs test data. When the workflow is active, it outputs `{ method, headers, query, body }` of the real request. |
| Schedule | Starts an active workflow every N minutes or hours, every day at a time, or by a cron text. It outputs `{ timestamp }`. |
| HTTP Request | Calls a URL. Method, headers, body and timeout are settings. |
| Code | Runs JavaScript on the items. |
| IF | Sends each item to the `true` or `false` output. |
| Set | Adds fields to every item. |
| Send Email | Sends mail through SMTP. |
| EmailJS | Sends mail through the EmailJS API. |
| Workflow | Runs another workflow. See below. |
| Loop | Repeats blocks. See below. |
| Wait | Pauses the run for a number of seconds or minutes (up to 60 seconds), then sends the same items on. |
| Merge | Joins two branches into one list. It has two inputs. Modes: **append** (input 1 items, then input 2 items), **position** (item 1 with item 1, and so on; the option "keep" also keeps unpaired items), **field** (joins items that have the same value in a field; "keep1" also keeps unmatched items of input 1). If both items have the same field, the value from input 2 wins. The Input tab of the output panel shows each input separately. |
| Switch | Sends each item to the first rule that matches (up to 10 rules). Each rule has its own output. Items that match no rule go to the **Fallback** output. Rules use the same operators as IF. |
| Variable | Declares a variable for the run. You set the **name**, the **type** (string, number, boolean, object, array or any) and an optional **initial value**. Empty gives the default (empty text, 0, false, `{}`, `[]`, null). The items pass through unchanged. See "Variables" below. |
| Set Variable | Changes a variable. The **Variable** list shows the Variable blocks of the workflow. **Operations:** set (all types), add and subtract (number), append (string), push (array). The list of operations depends on the type. The items pass through unchanged. |

Values in settings can use `{{ $json.field }}` to read data from the item.

## Credentials

- The **Credentials** page lists your saved credentials. Add, edit, delete and test them there. A credential belongs to your account, so blocks in every workflow can pick it. The list shows which workflows use each credential, and the delete dialog warns you.
- Types: **API token (Bearer)** (header name and prefix can change), **Basic auth**, **Custom header**, **GitHub token**, **Azure DevOps PAT** (sent as Basic auth with an empty user) and **SMTP**.
- The HTTP Request block has a **Credential** field. The server adds the auth header when the block runs. The token does not enter the items, the run history or the export.
- **Allowed hosts**: a comma separated list. The block sends the token only to these hosts (`*.example.com` matches sub-domains). A request to another host fails. GitHub and Azure DevOps credentials start with `api.github.com` and `dev.azure.com`. An empty list allows any host.
- A request with a credential does not follow redirects, so the token cannot move to another host. The block returns the 3xx response.
- **Test** works for GitHub, Azure DevOps (needs the organization) and SMTP.
- Secret values are never sent back to the browser. When you edit, leave a secret empty to keep the saved value.

## Variables

- A variable lasts for one run. A new run starts again from the initial value.
- Each run saves its final values and a list of changes (block, action, before, after) in the run history. Open the **Variables** tab in the output panel, or open the run in History. The list keeps the first 200 changes, and a value over 2000 characters shows as "too large to show". Runs with no Variable block save nothing.
- Read a variable in any expression with `{{ $vars.name }}`. The Dynamic tab lists them in the **Variables** group.
- A Variable block must run before a block reads or changes the variable. A block that changes a variable without a declaration fails with a message. In a "Run from here" run, a Variable block that does not run is not declared.
- The type is fixed. A value that does not fit fails the block (text such as `5` fits a number). Fixed text for object, array and any is read as JSON (for any, text that is not JSON stays text).
- Names are unique in a run. A Variable block that runs again (for example in a loop) keeps the current value.
- A Workflow block shares the variables of the run. A block inside it can read and change the variables of the main workflow.
- `$vars` is a read-only copy in expressions. Changing it in an expression does not change the variable. Use Set Variable.
- Limits: 50 variables, and about 500 KB of values in total.

## How a run works

- A run needs a trigger block (Manual Trigger, Webhook or Schedule).
- Data moves as a list of items. Each block gets the items from the blocks before it and returns new items.
- Blocks run in order. A block with no input data is skipped.
- A block with many outputs (for example IF) sends items to one output handle.
- A cycle in the graph is an error. Use the Loop block to repeat things.
- Limits: 100 blocks in a workflow, 300 block runs in total for one run, 1 second for custom block code, and 10 seconds by default for an HTTP call.
- The run panel shows the status, the items and the time of each block. Nested blocks (sub-workflow and loop rounds) show below their parent.

## Adding blocks from a block

- Hover or select a block. A **+** button shows to the right of each output that has no connection. Click it, search, and pick a block. The new block is added to the right, connected to that output, and selected.
- You can also drag a connection from an output and drop it on empty canvas. The same search opens, and the block is added at the drop point.
- Trigger blocks are not listed, because they have no input. The + button is hidden while a run is active and for blocks inside an expanded Workflow block copy.

## The Blocks tab

Open **Blocks** in the top bar to manage block types. All users share the blocks.

- **Create a block:** set the name, the type id, the colour and the outputs. Add settings (name, label, type, default, help text). Write JavaScript.
  - Type id: a short unique key such as `my_block`. Use lowercase letters, digits and `_`. Do not change it after a workflow uses it.
  - Setting types: `text`, `textarea`, `select` (options separated by commas), `keyvalue` (list of name and value rows) and `workflow` (workflow picker).
  - Code: gets `items` and `params`. Return a list of items, or an object with one list for each output name.
- **Edit a built-in block:** you can add, edit and delete settings. The name and type of the original settings are locked, because the engine code depends on them.
- **Delete a block:** not possible while a workflow uses it.
- The block definition cannot be changed in the workflow editor. Only the values of the settings can.

Custom code runs in Node `vm`. This limits the run time only. It is **not** a security boundary. Do not use the app with users that you do not trust.

## Workflow block (sub-workflow)

- Pick a workflow in the block settings. The block stores a **copy** of that workflow. Editing the copy never changes the original, and later changes to the original do not reach the copy. Pick the workflow again to refresh the copy. This replaces your edits.
- Click the arrow on the block to expand the copy inside the canvas. You can edit it there: change settings, move, connect, delete, and add blocks (drop a block on the dashed frame, or click a block in the palette while a block of the copy is selected). Save stores the copy with the parent workflow.
- Data: the items that go into the block start the copy (through its trigger). The output of the last block that ran in the copy goes out of the block.
- Limits: nesting is at most 3 levels deep. Nested expansion in the editor is not supported. Blocks of different workflows cannot be connected.
- Older blocks that only point to a workflow by id still run the original until you expand them once.

## Loop block

The Loop block has two outputs:

- `loop`: connect the blocks that you want to repeat.
- `done`: connect the blocks that run after the loop.

The blocks on `loop` run once for each round. The output of the last block of a round is the result of the round.

| Mode | Behavior |
| --- | --- |
| `each` | One round for each batch of items (set the batch size). `done` gets all results together. |
| `times` | A fixed number of rounds. Each round gets the output of the round before. `done` gets the last output. |
| `until` | Repeats until a condition is true (same operators as IF, checked on the first output item). Runs at least once. `done` gets the last output. |

- **Maximum rounds** is from 1 to 100 (default 50). The run fails if the loop needs more rounds.
- The blocks on `loop` cannot connect back to the Loop block, and a block cannot be on both the `loop` and `done` paths.

## Run from here and pinned data

- **Run from here:** click the play button on a block, or use the button in the block settings. The run starts at that block.
  - A block before it is reused when its own stored output is still valid (same settings and a successful last run). The blocks before a reused block do not run.
  - A block before it without a valid stored output runs again. Before this happens, the app asks you to confirm if one of these blocks can send data (Send Email, EmailJS, Workflow, or an HTTP call that is not GET).
  - Edits to blocks above a reused block have no effect. Use **Run workflow** to apply them.
  - The start block, and the blocks that must run before it, get one empty item when they have no input. Blocks after the start block follow the normal rule.
  - The app keeps the last 5 runs of each workflow. A block that was skipped in a run keeps its last successful output.
  - A run cannot start inside a Loop block.
- **Pin data:** pin the output of a block from the output panel (**Pin**), or type JSON in the block settings (**Pinned data**). A pinned block does not run in test runs. It returns the pinned data. Unpin it to run it again.
  - A pin is saved with the workflow. It does not change when you change the settings of the block or its input.
  - A pin can be at most 1 MB. Pins on blocks inside a Loop or a sub-workflow are ignored.
- Stored runs and pins are plain JSON in the database and can hold private data.

## Active workflows (webhook and schedule)

- Turn on the **Active** switch in the editor. The server saves the workflow first, then it listens for the Webhook and Schedule blocks. It restores them when the server restarts.
- The Webhook block shows its URL after you save. Send a request with the HTTP method of the block. The server answers `202` at once and runs the workflow in the background. A wrong method, a wrong URL or an inactive workflow gives `404`.
- An active workflow runs the **saved** version. Save again after a change. Pins do not apply to these runs.
- Limits: 1 MB request body, 60 requests each minute for one URL, 5 runs at the same time (up to 50 wait), and a 5-minute time limit for each run. The `authorization` and `cookie` headers are not stored.
- The Webhook URL is the only protection: anyone with the URL can start the workflow. Do not share it.
- **Custom path**: a Webhook block can use `/api/hook/<your-path>` (3 to 60 letters, numbers, `-` or `_`). One path belongs to one active workflow. A custom path is easier to guess than the secret URL, so use it for public hooks only.
- **Regenerate URL**: makes a new secret URL when you save. The old URL stops working. It is not available with a custom path.
- **Respond**: *Immediately* (default) answers `202`. *When the last block finishes* waits for the run (30 seconds at most) and answers with the output of the last block: the `json` of one item, or a list for more items. A failed run answers `500`. After 30 seconds the answer is `202` and the run continues.
- **Listen for test event**: the editor saves the workflow, then waits 2 minutes for one request to the **test URL** (`/api/hook-test/<token>`, same method). The request fills the Test data of the block. It does not start the workflow.
- Automatic runs do not replace the stored output that Run from here and pins use. Use **Automatic runs** in the toolbar to see them.

## Import and export

- **Export** (editor toolbar) downloads a `.json` file with the name, blocks and connections. It has no credentials, no secret URL version, and no link to other workflows of your account (a Workflow block keeps its embedded copy).
- **Import** (Workflows page) creates a new inactive workflow from a file (up to 100 blocks). The server keeps only the known fields and checks the connections. A file with a block type that you do not have (for example a custom block from another account) is rejected, and the message lists the types. Select the credentials again after you import.

## Expressions

- **Dynamic fields:** the field list uses the stored output of the last run, pinned data, or the sample data of a Webhook block. If more than one block comes before this block, the fields of every earlier block are listed, and data from them is written as `{{ $('Block name').json.field }}`. Paths are written for you, for example `{{ $json.user.emails[0] }}` or `{{ $json["first name"] }}`.
- **Fixed / Dynamic / Expression:** each text field has a three-way switch. **Dynamic** shows a list of the previous blocks and their output fields. Pick one field, and the field gets that value. The value is saved as a `{{ }}` expression, so workflows work the same as before. Dynamic replaces the whole value. Use **Expression** for mixed text. If you leave Dynamic, the picked field is cleared. A field that has a longer `{{ }}` expression is an expression field (monospace, marked on the left). To switch it back to Fixed, remove the `{{ }}` parts first. A block that has no data yet must run, or have a pinned output, before its fields show.

Put JavaScript between `{{` and `}}` in a block field. A field that has only one expression keeps the type of the result (number, object, and so on).

- Variables: `$json` (input item), `$input.first()`, `$input.last()`, `$input.all()`, `$('Block name').json` (a block that ran before), `$now`, `$today`, `$if(condition, a, b)`.
- Examples: `{{ $json.price * 2 }}`, `{{ $json.name.toUpperCase() }}`, `{{ $('HTTP Request').json.id }}`.
- A plain `{{ $json.path }}` is read directly. Other expressions run in a separate worker thread with no `process`, `require` or network access. Limits: 50 ms for each expression, 200 expressions and 100,000 characters of result for each block.
- An unknown name, for example `{{ foo }}`, now fails the block with an error. Before, the text stayed unchanged.
- `$('Block name')` works only for blocks that already ran in the same run.

## Error handling and run data

Open a block and expand **Error handling** (not available on trigger blocks):

- **On error**: *Stop the workflow* (default) or *Continue with the input data*. With Continue, a failed block passes its input to the next block, and the output shows a "Failed and continued" note.
- **Retries on fail** (0 to 3) and **Wait between retries** (0 to 5 seconds). Only the failed block runs again. Retries are off by default. The run timeout still applies.

When a manual run fails, a dialog shows the block name and the error, with a link to the run in the history. The Output panel has an **Input / Output** switch for each block.

## Run history

The **History** button in the toolbar opens `/workflows/:id/history`.

- The table lists the stored runs with status, type (editor, webhook or schedule), start time, time used, number of blocks and the error. Filter by type and status. **Load more** shows older runs.
- Click a run number to open it. The page shows the workflow as it was during that run (stored with the run, so later edits do not change it) and the Output panel. Click a block to see its input and output.
- Delete one run with the bin button, or use **Clear history**. The last editor run is not deleted, because Run from here and pins use it.
- Editor runs keep the last 5. Automatic runs keep the last 200. A run that stored more than 1 MB for a block keeps the status but not the data of that block. Runs from before this feature have no workflow copy.

## Limits and known gaps

- The server runs one process. Two copies of the server would run each schedule twice.
- A run that hits the time limit is marked as failed, but its code keeps running until it ends.
- Credentials: HTTP Request blocks and Send Email blocks can use them. Other keys that you type into block settings are saved in the workflow.
- Editor runs keep only the last 5 runs. Automatic runs keep the last 200.
- All users can edit all custom blocks.
- Custom block code runs in a worker thread with a restricted `vm` context. It is not a full security boundary. Do not run code from people that you do not trust.
- Almost no automated tests.

## Benefits of Nexora compared with n8n

Nexora is not a replacement for n8n. It is a small base that you can read and change, made for organisations that host it themselves. These are the points where its design is an advantage.

### Building and changing blocks

| Area | Nexora | n8n |
| --- | --- | --- |
| Custom blocks | Write a reusable block in the app (**Blocks** tab) in plain JavaScript. It is available at once, with its own settings form. No build step, no package. | The Code node runs your own JavaScript in one workflow. A reusable custom node is a package with TypeScript and a build, or a community node. |
| Edit built-in blocks | One click copies a built-in block, and you change its settings and code. | Built-in nodes cannot be edited in the app. |
| One fixed data format | Every block gets and returns items like `{ json: {...} }`. The engine checks the output and shows a clear error. | Also uses items, with more options (binary data, paired items). |

### Using data from earlier blocks

| Area | Nexora | n8n |
| --- | --- | --- |
| Fixed, Dynamic or Expression | Each field has three modes. **Dynamic** shows a list of the earlier blocks and their output fields. You pick a field and you never type `{{ $json }}`. It also works inside an expanded Workflow block. | You write expressions, or drag a field from the input panel. |
| Safe expressions | Expressions run in a separate worker with a time limit and size limits. A name that does not exist fails the block with a clear message. | Expressions run in the main process with a security layer. |
| Variables | **Variable** and **Set Variable** blocks have a fixed type (string, number, boolean, object, array). A value that does not fit fails the block. Each run saves the final values and every change (block, before, after) in the run history. A new run starts from the default value. | Workflow variables are mostly fixed values. Changing a value during a run needs a Code node or a Set node. |

### Credentials

| Area | Nexora | n8n |
| --- | --- | --- |
| One place | A **Credentials** page. Save a GitHub token, an Azure DevOps PAT, an API token, Basic auth, a custom header or SMTP once. Blocks in every workflow can pick it. The page shows where each credential is used and warns before you delete one that is in use. | A credentials area with a pick list. |
| Token stays on its hosts | Each credential has **Allowed hosts**. The token goes only to those hosts, and a request with a credential does not follow redirects. | A credential is sent to the URL that the node uses. |
| Secrets stay hidden | Encrypted in the database (AES-256-GCM). Values never go back to the browser, and they are not in items, run history or exports. | The same: encrypted storage and hidden values. |

### Running and checking workflows

| Area | Nexora | n8n |
| --- | --- | --- |
| Run from a middle block | Reuses stored outputs, checks if they are still valid by the settings of each block, and warns before it runs a block with side effects again. | Uses stored run data and the dirty nodes that the editor tracks. |
| Starting on an empty branch | Run from here still runs a block that has no input (it gets one empty item). | Does not run a block whose parent has no data. |
| Run history | The workflow as it was during each run is stored with the run, so later edits do not change the old view. Variable values are stored too. | Stores the run data and, with a setting, the workflow copy. |
| Add a block fast | A **+** button on every free output, and a drop-on-canvas search. | The same idea. |
| Size and set-up | Two folders, plain JavaScript, and one Postgres database. You can read the whole engine in an afternoon. | A large monorepo with many packages, TypeScript and a long build. |
| Run cost | Small server and low memory. Good for one team or one internal tool. | Needs more resources, and a queue set-up for scale. |
| Learning | Good for learning how a workflow tool works: a graph, a run order, branches, loops and sub-workflows. | Hard to read as a first project. |

### Built for organisations that run it themselves

Nexora is open source and made to run inside your own organisation. You host it on your own machines or network, so your data, tokens and workflows stay with you. Because the code is small and plain JavaScript, your team can use it as a base and change it to fit your own rules:

- **Your data stays inside.** One server and one Postgres database that you control. Credentials are encrypted with your own `CREDENTIALS_KEY`. Nothing is sent to a third party.
- **Your own blocks.** Build the blocks that match your internal systems (for example an internal API or a deployment tool) in the **Blocks** tab, without a package or a build step. Copy and change a built-in block when you need a different behaviour.
- **Your own tokens in one place.** Store the GitHub token, Azure DevOps PAT or API tokens of the organisation once. Limit each token to the hosts it may call.
- **Easy to change.** The whole engine is readable in an afternoon. Add a trigger, a credential type, a login method or an approval step in the same code base, without waiting for a vendor.
- **Small to run.** Low memory and no queue set-up, so one internal server can serve a team.
- **Clear next steps for growth.** Roles and sharing, OAuth2 credentials, more integrations and error workflows are planned areas where your team can extend the base to match company policy.

Nexora is not a hosted product with hundreds of ready integrations. It is a base for teams that want to own and shape their automation tool.

## History of this project

1. Created `server/` (Express, Postgres, JWT login) with `routes`, `controllers`, `auth` and `db` folders.
2. Created `client/` (React, Vite) with sign in, sign up and a workflow list.
3. Added the canvas editor (`@xyflow/react`) with a block palette and a settings panel.
4. Added the run engine, the Run button and the run panel.
5. Added Send Email and EmailJS blocks, and the key/value setting type.
6. Moved block definitions into the database and added the Blocks tab.
7. Added the Workflow block with expand and edit, then changed it to store a copy.
8. Added the Loop block.
9. Moved `server/` and `client/` into one project folder.
10. Added function blocks, copying of built-in blocks and SMTP credentials inside the Send Email block.
11. Added Run from here, saved runs and pinned data.
