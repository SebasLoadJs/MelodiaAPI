const axios = require("axios")

async function githubstalk(user) {
    const u = String(user || '').trim()
    if (!u) throw new Error('Parametro "user" es requerido.')

    let data
    try {
        const resp = await axios.get('https://api.github.com/users/' + encodeURIComponent(u), {
            timeout: 15000,
            headers: {
                'User-Agent': 'MelodiaAPI'
            },
            validateStatus: (s) => s >= 200 && s < 400
        })
        data = resp.data
    } catch (e) {
        const status = e && e.response ? e.response.status : 0
        if (status === 404) throw new Error('User not found')
        const msg = e && e.message ? e.message : 'GitHub request failed'
        throw new Error(msg)
    }

    return {
        username: data.login,
        nickname: data.name,
        bio: data.bio,
        id: data.id,
        nodeId: data.node_id,
        profile_pic: data.avatar_url,
        url: data.html_url,
        type: data.type,
        admin: data.site_admin,
        company: data.company,
        blog: data.blog,
        location: data.location,
        email: data.email,
        public_repo: data.public_repos,
        public_gists: data.public_gists,
        followers: data.followers,
        following: data.following,
        // Back-compat typo
        ceated_at: data.created_at,
        created_at: data.created_at,
        updated_at: data.updated_at
    }
}

module.exports = function(app) {
app.get('/stalk/github', async (req, res) => {
       const { user } = req.query
         try {
             const results = await githubstalk(user);  
             res.status(200).json({
                 status: true,
                 result: results
             });
         } catch (error) {
            res.status(502).json({
                status: false,
                code: 502,
                error: error && error.message ? error.message : 'GitHub stalk failed'
            });
         }
});
 
}
