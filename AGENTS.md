# Protected files

- Never delete, overwrite, rename, or empty `.env` or any `.env.*` file.
- Never remove or change existing variable names or values. Only append new variables, and only when I ask.
- Never run commands that touch these files (rm, mv, git clean, git checkout/restore/reset on them, sed -i, > redirection).
- Don't print or copy secret values into chat, logs, or commits.
- If a task seems to need changing .env, stop and ask me first. Put new keys in `.env.example` with placeholder values.
