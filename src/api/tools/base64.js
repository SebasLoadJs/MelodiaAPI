module.exports = function (app) {
    app.get('/tools/base64', (req, res) => {
        try {
            const { text, mode = 'encode' } = req.query;

            if (!text) {
                return res.status(400).json({
                    status: false,
                    error: 'Parameter "text" wajib diisi.'
                });
            }

            if (mode === 'decode') {
                const decoded = Buffer.from(text, 'base64').toString('utf8');
                return res.status(200).json({
                    status: true,
                    mode,
                    result: decoded
                });
            }

            const encoded = Buffer.from(text, 'utf8').toString('base64');
            return res.status(200).json({
                status: true,
                mode: 'encode',
                result: encoded
            });
        } catch (error) {
            return res.status(500).json({
                status: false,
                error: error.message
            });
        }
    });
};
