const yts = require('yt-search')
yts.search(process.argv[2]).then(result => process.stdout.write(JSON.stringify(result)))
  .catch(() => { process.stderr.write('YouTube search unavailable'); process.exitCode = 1 })
