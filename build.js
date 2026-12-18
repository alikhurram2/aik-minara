'use strict';
const fs = require('node:fs');
const path = require('node:path');
const output = path.join(__dirname, 'public');
fs.mkdirSync(output, { recursive: true });
const files = ['index.html', 'styles.css', 'config.js', 'app.js', 'daily-wisdom.js', 'khutbah.js', 'khutbah-ui.js', 'tabs.js', 'site-content.js', 'admin', 'khutbah'];
for (const file of files) fs.cpSync(path.join(__dirname, file), path.join(output, file), { recursive: true });
