# Auto: a small workflow automation app

Auto is a small tool in plain JavaScript. You build a workflow from blocks on a canvas, connect the blocks, and run the workflow.
n8n inspired it. It does not use n8n code. It is a learning project and not a replacement for n8n.

- `server/`: Express API with Postgres storage and the run engine.
- `client/`: React app (Vite) with the canvas editor.

## What the app can do

- Sign up and sign in. Each user sees only their own workflows.
- Create, open, save, rename and delete workflows.
- Edit a workflow on a canvas: add blocks, move them, connect them, set the settings of each block, delete blocks.
- Run a workflow and see the output of each block.
- Run a workflow **from any block** (Run from here), and **pin** the output of a block so the block does not run again in test runs.
- Create and edit block types in a **Blocks** tab: copy a built-in block, or write a new **function block** in JavaScript.
- Save mail credentials (SMTP) from inside the Send Email block. They are encrypted in the database.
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
auto/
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
| `GET /workflows/:id/triggers` | The Webhook and Schedule blocks of a workflow, with the webhook paths. |
| `POST /workflows/:id/activate`, `POST /workflows/:id/deactivate` | Turn automatic start on or off. |
| `ALL /hook/:token` | **Public, no login.** The webhook URL. The token is secret. It answers `202` and runs the workflow in the background. |
| `PUT /workflows/:id/pins/:nodeId`, `DELETE /workflows/:id/pins/:nodeId` | Pin the output of a block (from the last run, or from the data in the body), or remove the pin. |
| `GET/POST /credentials`, `PUT/DELETE /credentials/:id` | Saved credentials. The secret values never go back to the browser. |
| `GET /node-types` | The block definitions for the palette and settings panel. |
| `GET/POST /blocks`, `PUT/DELETE /blocks/:type` | Manage block definitions. |

## Data model (Postgres)

- `users`: email and password hash (bcrypt).
- `workflows`: `name`, `data` (JSON with `nodes` and `edges`), `pin_data` (pinned outputs) and `active`, linked to a user.
- `block_definitions`: one row for each block type: label, colour, inputs, outputs, default settings, setting fields, `builtin` flag and custom `code`.
- `credentials`: saved credentials of a user. The data is encrypted with AES-256-GCM.
- `executions`: the last 5 editor runs and the last 100 automatic runs of each workflow (the `mode` column is `manual`, `webhook` or `schedule`), with the result of each block.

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

Values in settings can use `{{ $json.field }}` to read data from the item.

## How a run works

- A run needs a trigger block (Manual Trigger, Webhook or Schedule).
- Data moves as a list of items. Each block gets the items from the blocks before it and returns new items.
- Blocks run in order. A block with no input data is skipped.
- A block with many outputs (for example IF) sends items to one output handle.
- A cycle in the graph is an error. Use the Loop block to repeat things.
- Limits: 100 blocks in a workflow, 300 block runs in total for one run, 1 second for custom block code, and 10 seconds by default for an HTTP call.
- The run panel shows the status, the items and the time of each block. Nested blocks (sub-workflow and loop rounds) show below their parent.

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
- Automatic runs do not replace the stored output that Run from here and pins use. Use **Automatic runs** in the toolbar to see them.

## Error handling and run data

Open a block and expand **Error handling** (not available on trigger blocks):

- **On error**: *Stop the workflow* (default) or *Continue with the input data*. With Continue, a failed block passes its input to the next block, and the output shows a "Failed and continued" note.
- **Retries on fail** (0 to 3) and **Wait between retries** (0 to 5 seconds). Only the failed block runs again. Retries are off by default. The run timeout still applies.

When a manual run fails, a dialog shows the block name and the error. The Output panel has an **Input / Output** switch for each block. Click a row in **Automatic runs** to open that run in the panel.

## Limits and known gaps

- The server runs one process. Two copies of the server would run each schedule twice.
- A webhook cannot return data from the workflow yet. It only confirms that the request arrived.
- A run that hits the time limit is marked as failed, but its code keeps running until it ends.
- There is no "listen for test event" mode yet.
- Credentials exist for SMTP only. Other keys that you type into block settings are saved in the workflow.
- Editor runs keep only the last 5 runs. Automatic runs keep the last 100, and the toolbar shows the last 20 as a short list with no data view.
- All users can edit all custom blocks.
- Custom block code is not sandboxed for security.
- Almost no automated tests.

## Benefits of Auto compared with n8n

Auto is not a replacement for n8n. It gives you a small base that you can read and change. These are the points where its design is an advantage:

| Area | Auto | n8n |
| --- | --- | --- |
| Size and set-up | Two folders, plain JavaScript, and one Postgres database. You can read the whole engine in an afternoon. | A large monorepo with many packages, TypeScript and a long build. |
| Custom blocks | Write a reusable block in the app (Blocks tab) in plain JavaScript. It is available at once, with its own settings form. No build step, no package. | The Code node runs your own JavaScript in one workflow. A reusable custom node is a package with TypeScript and a build, or a community node. |
| Copy and change a built-in block | One click copies a built-in block, and you change its settings and code. | Built-in nodes cannot be edited in the app. |
| One fixed data format | Every block gets and returns items like `{ json: {...} }`. The engine checks the output and shows a clear error. | Also uses items, with many more options (binary data, paired items). |
| Run from a middle block | Reuses stored outputs, checks if they are still valid by the settings of each block, and warns before it runs a block with side effects again. | Uses stored run data and the dirty nodes that the editor tracks. |
| Starting on an empty branch | Run from here still runs a block that has no input (it gets one empty item). | Does not run a block whose parent has no data. |
| Credentials in the node | Create an SMTP credential inside the Send Email block. The secret never goes back to the browser. | A separate credentials area and a pick list. |
| Run cost | Small server and low memory. Good for one team or one internal tool. | Needs more resources, and a queue set-up for scale. |
| Learning | Good for learning how a workflow tool works: a graph, a run order, branches, loops and sub-workflows. | Hard to read as a first project. |

Where n8n is better: it has hundreds of integrations, real triggers and schedules, full run history, queues and scaling, roles and sharing, and a long security review. Use n8n for production automation. Use Auto when you want a small tool that you can fully understand and change.

## History of this project

1. Created `server/` (Express, Postgres, JWT login) with `routes`, `controllers`, `auth` and `db` folders.
2. Created `client/` (React, Vite) with sign in, sign up and a workflow list.
3. Added the canvas editor (`@xyflow/react`) with a block palette and a settings panel.
4. Added the run engine, the Run button and the run panel.
5. Added Send Email and EmailJS blocks, and the key/value setting type.
6. Moved block definitions into the database and added the Blocks tab.
7. Added the Workflow block with expand and edit, then changed it to store a copy.
8. Added the Loop block.
9. Moved `server/` and `client/` into this `auto/` folder.
10. Added function blocks, copying of built-in blocks and SMTP credentials inside the Send Email block.
11. Added Run from here, saved runs and pinned data.
