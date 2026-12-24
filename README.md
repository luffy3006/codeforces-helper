# CF Problem Practice for VS Code

CF Problem Practice brings Codeforces practice and contest workflows into VS Code
and Code OSS. Browse problems, inspect statements, run tests, and submit code
without switching between several tools.

## Features

- **Problem explorer:** Browse Codeforces and CSES problems. Filter by rating,
  tags, contests, favorites, and supported problem sheets.
- **Problem preview:** Read problem statements, sample tests, limits, and tags
  in an editor webview.
- **Test cases:** Run sample and custom test cases, add cases, and edit their
  input and expected output. Matching input and output cases are highlighted
  together when hovered.
- **Submit from the editor:** Submit the active solution through the existing
  Codeforces submission workflow. Install the
  [CPH Submit browser add-on](https://github.com/agrawal-d/cph-submit) to use
  this feature.
- **CP-31 solution viewer:** Read a local, read-only C++ solution when a
  matching problem is available in the included CP-31 collection. Source is
  bundled in the extension package, so viewing it needs no GitHub request or
  first-run download. The bundle contains a snapshot of the
  [CP-31-Sheet repository](https://github.com/Tejas-Santosh-Nalawade/CP-31-Sheet);
  installing a newer extension version is how to receive an updated snapshot.
- **Jiangly reference:** Open Jiangly's Codeforces solution page using a link.
  The extension does not download or display Jiangly's source.
- **Graded hints:** View progressive hints for supported Codeforces problems.
- **Problem ID search:** Search and open a problem by ID, such as `1958B`.
- **Browser companion:** Open a Codeforces problem in the extension from
  Chrome or Firefox and connect the editor submission workflow.
- **Problem organization:** Track solved problems with a Codeforces handle,
  mark favorites, sort problem lists, and choose a random problem by rating.

## Install

### VS Code and Code OSS Marketplace

1. Open the Extensions view.
2. Search for **CF Problem Practice**.
3. Select **Install**.

The CP-31 C++ files are included in the extension package and are available
locally after installation.

### Install a VSIX

Download a `.vsix` release, then run **Extensions: Install from VSIX...** from
the Command Palette, or install it from a terminal:

```sh
code --install-extension codeforces-practice-workbench-1.3.8.vsix
```

For Code OSS, use its executable (often `code-oss`) instead of `code`.

## Getting started

1. Open the CF Problem Practice view in the VS Code activity bar.
2. Browse by category or search by problem ID.
3. Open a problem to read its statement and examples.
4. Expand **Solutions** to view the bundled CP-31 source or open the Jiangly
   reference link.
5. To submit from VS Code, install the CPH Submit add-on for
   [Firefox](https://addons.mozilla.org/en-US/firefox/addon/cph-submit/) or
   [Chrome](https://chromewebstore.google.com/detail/cph-submit/ekplnobooikgpdbobcciehbhcmlklgnc),
   and keep the browser open. Then write your solution and use the submit
   command.

The included CP-31 collection is read directly from the installed extension.
It is not downloaded or synchronized while browsing. Newer extension releases
can include a newer snapshot.

## Browser companion for Chrome and Firefox

The CPH Submit add-on above is enough for submitting code from VS Code. To also
open Codeforces problems in the extension with the green **+** button, use the
bundled browser companion. It connects to the extension's local server on
`127.0.0.1:27121`. Keep CF Problem Practice running and open a project folder in the
editor before using it.

1. In the extension source repository, run `npm run build-browser-extension`.
2. **Chrome:** open `chrome://extensions`, enable Developer mode, select
   **Load unpacked**, and choose `browser-extension/dist/chrome`.
3. **Firefox:** open `about:debugging#/runtime/this-firefox`, select **Load
   Temporary Add-on**, and choose
   `browser-extension/dist/firefox/manifest.json`.
4. Open a Codeforces problem and use the green **+** beside the problem title.
5. To submit, use the submit action in CF Problem Practice. The companion opens the
   matching Codeforces form and submits the active editor source.

The configured Codeforces language must be available in the submission form.
The browser companion only polls while a Codeforces problem page is open.

## Links

- [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=PointySalt.codeforces-practice-workbench)
- [GitHub repository](https://github.com/luffy3006/codeforces-helper)
- [Bundled CP-31 source repository](https://github.com/Tejas-Santosh-Nalawade/CP-31-Sheet)

## Acknowledgements

This extension was inspired by and includes parts of:

- [CPH (Competitive Programming Helper)](https://github.com/agrawal-d/cph)
- [Competitive Companion](https://github.com/jmerle/competitive-companion)
- [LeetCode for VS Code](https://github.com/LeetCode-OpenSource/vscode-leetcode)
