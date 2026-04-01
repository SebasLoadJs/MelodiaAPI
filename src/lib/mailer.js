const nodemailer = require('nodemailer')

function smtpConfigured() {
  return !!(
    process.env.SMTP_HOST &&
    process.env.SMTP_PORT &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS &&
    process.env.SMTP_FROM
  )
}

function createTransport() {
  const port = Number(process.env.SMTP_PORT || 587)
  const secure = String(process.env.SMTP_SECURE || '') === '1' || port === 465
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  })
}

async function sendMail({ to, subject, text, html }) {
  if (!smtpConfigured()) {
    // Dev fallback: log to server.
    console.log('[mailer] SMTP no configurado. Email simulado:')
    console.log({ to, subject, text })
    return { simulated: true }
  }

  const transporter = createTransport()
  const info = await transporter.sendMail({
    from: process.env.SMTP_FROM,
    to,
    subject,
    text,
    html
  })
  return info
}

module.exports = {
  sendMail,
  smtpConfigured
}
