const { chromium } = require("playwright");
(async () => {
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 720, height: 300 }, deviceScaleFactor: 2 });
await p.goto("file://" + process.cwd() + "/diagram.html");
await p.screenshot({ path: "diagram.png" });
await b.close();
})();
