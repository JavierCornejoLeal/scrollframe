---
"@scrollframe/core": patch
---

Without connection, a sequence no longer asks for every frame over and over: after a few failures in a row it only asks for the one to show, until the next retry. When the connection is back, the frame at the current scroll position is downloaded first.

Leaving the page of a sequence in a single-page app cancels the downloads in progress, which used to go on to the end. So does a resize that changes the frame set, such as turning a phone. In Safari, which cannot cancel an image, they still finish.
