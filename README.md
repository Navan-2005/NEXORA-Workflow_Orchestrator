# Nexora: a workflow automation app

Nexora is a small tool in plain JavaScript. You build a workflow from blocks on a canvas, connect the blocks, and run the workflow.
See "Benefits of Nexora compared with n8n" for the points where it does better.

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
| `JWT_SECRET` | Secret for the login token. It also makes the secret part of each webhook URL, so if you change it, all webhook URLs change. Use a long random value. |
| `CREDENTIALS_KEY` | **Required for saved credentials.** 64 hex characters. It encrypts the credentials in the database. If you change it, saved credentials cannot be read. Create one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `PORT` | Optional. Server port. Default is 3000. |
| `ALLOW_PRIVATE_SMTP` | Optional. Set to `true` in development only, to let an SMTP credential use a private host such as `localhost`. |

Mail settings are not in `.env`. Save an SMTP credential on the **Credentials** page. The login token lasts 7 days, and a run that starts by itself has a 5 minute limit.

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


## Limits and known gaps

- The server runs one process. Two copies of the server would run each schedule twice.
- A run that hits the time limit is marked as failed, but its code keeps running until it ends.
- Credentials: HTTP Request blocks and Send Email blocks can use them. Other keys that you type into block settings are saved in the workflow.
- Editor runs keep only the last 5 runs. Automatic runs keep the last 200.
- A custom block belongs to the user who made it. Other users cannot see, edit or delete it, and they cannot use it in their workflows. Blocks cannot be shared yet.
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

