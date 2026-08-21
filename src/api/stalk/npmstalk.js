const axios = require("axios")
const cheerio = require("cheerio")
 
async function npmstalk(packageName) {
  let stalk = await axios.get("https://registry.npmjs.org/"+encodeURIComponent(packageName), { timeout: 15000 })
  let versions = stalk.data.versions
  let allver = Object.keys(versions)
  let verLatest = allver[allver.length-1]
  let verPublish = allver[0]
  let packageLatest = versions[verLatest]
  const latestDeps = (packageLatest && packageLatest.dependencies) ? Object.keys(packageLatest.dependencies) : [];
  const publishDeps = (versions[verPublish] && versions[verPublish].dependencies) ? Object.keys(versions[verPublish].dependencies) : [];
  return {
    name: packageName,
    versionLatest: verLatest,
    versionPublish: verPublish,
    versionUpdate: allver.length,
    latestDependencies: latestDeps.length,
    publishDependencies: publishDeps.length,
    publishTime: stalk.data.time.created,
    latestPublishTime: stalk.data.time[verLatest]
  }
}

module.exports = function (app) {
app.get('/stalk/npm', async (req, res) => {
       const { q } = req.query
        try {
            if (!q) {
              return res.status(400).json({ status: false, error: 'Parametro "q" es requerido.' });
            }
            const results = await npmstalk(q);  
            res.status(200).json({
                status: true,
                result: results
            });
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
});
}
