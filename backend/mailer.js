const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: 'yaycyanarac250513@gmail.com',
    pass: 'dkkn jvbl mrdl cnjp'
  }
});

const enviarCorreo = async (to, subject, html) => {
  try {
    await transporter.sendMail({
      from: '"Limpieza Hogar" <yaycyanarac250513@gmail.com>',
      to,
      subject,
      html
    });

    console.log('Correo enviado a:', to);
  } catch (error) {
    console.error('Error enviando correo:', error);
  }
};

module.exports = enviarCorreo;