# picture

Draws and changes pictures for chats of any model, through any service that draws.

| | |
|---|---|
| Category | `io` |
| Commands | `picture` |
| Skill | [skills/picture/SKILL.md](skills/picture/SKILL.md), how an assistant uses it |
| Depends on | `core` (text kit), `chat` (who asks, the limits), `files` (where pictures land) |
| Data | `<YENA_DATA>/picture/picture.json`: who draws when nobody is named |
| Not exported | nothing |

Gemini and Grok draw today, each with an API key from the account module (`gemini-key`, `xai-key`, then `account grant picture`). None of them is put first: with several ready and none named or chosen, the command asks for a name. Another module adds a service with `registerMaker` from `src/public.ts`.

A Grok or Gemini sign-in without an API key does not draw here. Grok's own drawing tool still works in a subchat of that model, and what it draws lands among the files too.

The prompt and the source pictures leave this server, so an assistant's `picture make` asks the user. The tokens go to the same count as every other call (`usage`).

## Development

`mod check <folder>` compares the module with yena's layout, `mod test <folder>` runs its typecheck and tests, and `mod install <folder>` turns it on.
