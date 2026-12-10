---
title: Follow and cancel workspace operations
description: See progress, open results, and recover after cancelling or interrupting a long write.
navigation:
  group: Guide
  order: 26
---

Open **Operations** in the top bar during a long write. The panel shows how many items Pitbox has processed, the current item, and the estimated time left when available. You can close the update review and continue navigating.

While a write runs, you can search and filter Skills, open their details, and browse Packs, Installations and the Inbox. The top bar names the operation and shows **Results may change** because reads can use the last saved workspace data. Hover over a disabled action or focus **Operations** with the keyboard to hear the reason and progress. Write buttons become available again when the operation finishes, without a reload. If a busy notification appears, follow the write in **Operations** before reviewing your changes again.

Select **View results** in the completion notification to open the result dialog. An unseen result is also available from **Operations** after a reload. Opening it marks it as seen for the current browser tab. If a batch has errors, its result shows the affected item, reason and error code.

Select **Cancel operation** to stop before the next item. Pitbox keeps completed items and finishes the current item first. The result lists completed items, counts skipped or remaining items, and offers to review the remaining work. Use **Copy command** to recover from the terminal. If the worker stopped unexpectedly, **Interrupted** shows the last saved checkpoint. Start with the suggested recovery command, such as:

```sh
pitbox update --all --check
```

When **Connection lost, retrying** appears, the app keeps the latest known result and retries automatically. Polling pauses while the tab is hidden.

If cancellation fails, reopen **Operations** to see whether the run already ended. If it is still running, retry **Cancel operation**.

- [Operation records](../reference/operations.md)
- [Local UI](../how-to/use-the-local-ui.md)
- [Documentation home](../index.md)
