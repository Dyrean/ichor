The task board people see in the sidebar. Use it when someone mentions the board, a card or their tasks. Each card is a shared object of the kind `kanban`:

- See the cards with ichor_object_list, kind `kanban`.
- Add one with ichor_object_upsert: kind `kanban`, a short title, and data_json `{"column":"todo","note":"details, if any"}`. The columns are `todo`, `doing` and `done`.
- Change or move one with its `id`. Send its title and all of its data again, as they are replaced.
- Move a card to `doing` when you start on it, and to `done` once it is finished and checked. Delete cards only when asked.
