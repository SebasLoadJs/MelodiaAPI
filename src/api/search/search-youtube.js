const { searchYouTube } = require('../../lib/youtubeSearchProvider');
    
module.exports = function(app) {
app.get('/search/youtube', async (req, res) => {
        const { q } = req.query;
        if (!q) {
            return res.status(400).json({ status: false, error: 'Query is required' });
        }
        try {
            const search = await searchYouTube(q, { signal: req.abortSignal });
            const ytTracks = search.videos;
            if (!search.available && !ytTracks.length) {
                return res.status(503).json({ status: false, error: 'La búsqueda de YouTube no está disponible temporalmente.' });
            }
            res.status(200).json({
                status: true,
                result: ytTracks
            });
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
    });
}
