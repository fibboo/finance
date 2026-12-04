# Commands

The `gh` and project commands of the `issue-writer` skill. Ids and status options are in **Repository and Project** of `SKILL.md`.

Prepare body files as **Approval and Body Files** of `SKILL.md` describes.

Issues:

- Create: `gh api repos/fibboo/finance/issues -f title="<title>" -F body=@<file> -f "labels[]=<Type>" [-f "labels[]=Container"] -f "assignees[]=<login>" --jq '.number, .html_url'`, where `<login>` is the output of `gh api user --jq .login`.
- Fetch: `gh api repos/fibboo/finance/issues/<number> --jq '{number, title, body, labels: [.labels[].name], state, url: .html_url}'`.
- Edit: `gh api -X PATCH repos/fibboo/finance/issues/<number> [-f title="<title>"] [-F body=@<file>] [-f "labels[]=<label>" ...]`. `labels[]` replaces the whole label set, so list every label the issue keeps.
- Comment: `gh api repos/fibboo/finance/issues/<number>/comments -F body=@<file> --jq .html_url`.
- Link a sub-issue: get its numeric id with `gh api repos/fibboo/finance/issues/<child_number> --jq .id`, then run `gh api -X POST repos/fibboo/finance/issues/<parent_number>/sub_issues -F sub_issue_id=<id>`.
- Verify the links: `gh api repos/fibboo/finance/issues/<parent_number>/sub_issues --jq '.[].number'`.
- Set a blocker, one call per pair: get the blocker's numeric id with `gh api repos/fibboo/finance/issues/<blocker_number> --jq .id`, then run `gh api -X POST repos/fibboo/finance/issues/<number>/dependencies/blocked_by -F issue_id=<id>`.
- Remove a blocker: `gh api -X DELETE repos/fibboo/finance/issues/<number>/dependencies/blocked_by/<id>`, with the blocker's numeric id.
- List the blockers with their state, to verify them or to check whether work may start: `gh api repos/fibboo/finance/issues/<number>/dependencies/blocked_by --jq '.[] | [.number, .state] | @tsv'`.

Project, through the tools of the `github-projects` MCP server (`.mcp.json`):

- Add an issue: `projects_write` with `{"method": "add_project_item", "owner": "fibboo", "project_number": 3, "item_owner": "fibboo", "item_repo": "finance", "item_type": "issue", "issue_number": <number>}`. It returns the issue's `item_id`, the existing one when the issue is already in the project.
- Set its status: `projects_write` with `{"method": "update_project_item", "owner": "fibboo", "project_number": 3, "item_owner": "fibboo", "item_repo": "finance", "issue_number": <number>, "updated_field": {"name": "Status", "value": "<status name>"}}`. The response's `fields` show the status set.
- Read its status: add the issue as above to get its `item_id`, then `projects_get` with `{"method": "get_project_item", "owner": "fibboo", "project_number": 3, "item_id": <item_id>, "field_names": ["Status"]}` and read the value of the `Status` field.

Where the `github-projects` tools are not in the session or their calls fail, use `gh project`, which needs the `project` scope; on a scope error, tell the user to run `gh auth refresh -h github.com -s project` (in Claude Code: `! gh auth refresh -h github.com -s project`) and retry:

- Add an issue and get its item id: `gh project item-add 3 --owner fibboo --url <issue_url> --format json`, and read `.id`; it returns the existing item for an issue already in the project.
- Set its status: `gh project item-edit --project-id PVT_kwHOABjdYM4AFY44 --id <item_id> --field-id PVTSSF_lAHOABjdYM4AFY44zgDGv5k --single-select-option-id <option_id>`, with the option id from **Repository and Project** of `SKILL.md`.
- Read its status: `gh issue view <number> -R fibboo/finance --json projectItems --jq '.projectItems[] | select(.title == "fibboo-finace") | .status.name'`.

Where those commands are refused too, finish the other steps and end the report with each issue and the status it should have, for the developer to set. If any project step fails after an issue was created, report the incomplete step and resume from the existing issue rather than creating a duplicate.
