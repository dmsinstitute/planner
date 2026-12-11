# Franklin life area

Franklin is a **built-in life area** (alongside Personal and Jobs), not an optional nav module. Machine projects live in the Franklin area; geometry stays on the local Franklin host. Planner stores only design id, endpoint, digests, gate ids, and task state.

## Prerequisites

- Planner API: `npm run dev:api` (`:8787`)
- Local Franklin HTTP (default `http://localhost:8788`) — or POST a snapshot body when Franklin has no HTTP surface

## Link a project

1. Switch Area → **Franklin**
2. Create or open a project
3. On **Overview**, set **Franklin design id** (e.g. `fqd1_kestrel`) and **endpoint**
4. Open the **Machine plan** tab → **Sync from Franklin**

## Sync

```
POST /api/projects/:id/franklin/sync
```

Optional body:

```json
{
  "force": false,
  "snapshot": {
    "fab_ready": false,
    "digest": "…",
    "gates": [
      {
        "id": "power_closed",
        "passed": false,
        "vacuous": false,
        "causes": ["…"],
        "recovery": ["…"]
      }
    ]
  }
}
```

When `snapshot` is omitted, the API fetches from the project’s `franklinEndpoint` (several path patterns; see `apps/api/src/providers/franklin.ts`).

### Mapping

| Franklin gate | Task |
|---------------|------|
| passed | `franklinState=done`, `status=completed`, `closedBy=franklin` |
| failed | `franklinState=open`, blocker / next action filled |
| vacuous | `franklinState=blocked`, never auto-completed |

Digest match skips regen unless `force: true`.

## Rules

- Generated tasks cannot be completed by the user unless **override + reason** (`POST /api/tasks/:id/override`).
- Manual tasks are user-closable and do not affect gate truth.
- Project **Complete** for Franklin-linked projects requires `fab_ready`, zero vacuous/blocked open generated gates.

## Locality

Only URL + design id are stored. No STEP/STL/mesh in Planner SQLite.
