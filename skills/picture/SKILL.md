---
name: picture
description: Draw a picture or change one with the picture console command, whichever model you are. Use when the user wants an image, illustration, icon or a change to a picture.
commands: picture
---

# Pictures

Console tool: `mcp__yena__run_command`.

- `picture make "<prompt>"`: draws and shows it to the user in the chat. The user is asked first; it may cost money.
  - `--from f1,f2`: change these pictures or start from them. A picture on disk gets an id with `files put <path>`.
  - `--shape 16:9`, `--with <maker>`.
- `picture makers`: who can draw now and what the others miss.
- `picture use <maker>`: who draws when nobody is named. That is the user's choice.

Write the prompt in full sentences: the subject, the style, the light, the framing and any words that must be in the picture. To change a picture, say only what changes and what stays.

Draw one, look at whether it fits, then change it with `--from`. Several tries at once cost several times as much.

If no maker has a key, a subchat with a model that draws itself also works: its picture comes back in the report as a file id. Show it with `files show <id>`.
