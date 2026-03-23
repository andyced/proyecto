console.log('SERVER CORRECTO LEVANTADO');

const express = require('express');
const cors = require('cors');
const nodemailer = require('nodemailer');
const db = require('./db');
const crypto = require('crypto');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

const ADMIN_USER = 'misionadmin';
const ADMIN_PASS = '26impecable20';

const EMAIL_USER = 'yaycyanarac250513@gmail.com';
const EMAIL_PASS = 'dkknjvblmrdlcnjp';

const adminTokens = new Set();
const clientTokens = new Map();

function generarToken() {
  return crypto.randomBytes(24).toString('hex');
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

function verificarAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No autorizado' });
  }

  const token = authHeader.split(' ')[1];

  if (!adminTokens.has(token)) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }

  next();
}

function verificarAuthCliente(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No autorizado' });
  }

  const token = authHeader.split(' ')[1];

  if (!clientTokens.has(token)) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }

  req.idCliente = clientTokens.get(token);
  next();
}

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: EMAIL_USER,
    pass: EMAIL_PASS
  }
});

async function enviarCorreo(destinatario, asunto, html) {
  try {
    if (!destinatario) return;

    await transporter.sendMail({
      from: `"Misión Impecable" <${EMAIL_USER}>`,
      to: destinatario,
      subject: asunto,
      html
    });

    console.log(`Correo enviado a ${destinatario}`);
  } catch (error) {
    console.error('Error enviando correo:', error);
  }
}

function formatearFecha(fecha) {
  if (!fecha) return '';
  const f = new Date(fecha);
  if (isNaN(f.getTime())) return fecha;
  return f.toLocaleDateString('es-HN');
}

function crearPlantillaCorreo({ nombre, titulo, mensaje, fecha, hora, detallesExtra = '' }) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; background: #ffffff; border: 1px solid #dcecfb; border-radius: 16px; overflow: hidden;">
      <div style="background: #16324f; color: white; padding: 20px; text-align: center;">
        <h2 style="margin: 0;">Misión Impecable</h2>
      </div>

      <div style="padding: 24px; color: #333;">
        <h3 style="margin-top: 0;">Hola ${nombre || 'cliente'}</h3>
        <p style="font-size: 16px; line-height: 1.6;"><strong>${titulo}</strong></p>
        <p style="font-size: 15px; line-height: 1.6;">${mensaje}</p>

        ${
          fecha || hora
            ? `
          <div style="background: #eef6fd; border-radius: 12px; padding: 16px; margin: 20px 0;">
            ${fecha ? `<p style="margin: 0 0 8px 0;"><strong>Fecha:</strong> ${fecha}</p>` : ''}
            ${hora ? `<p style="margin: 0;"><strong>Hora:</strong> ${hora}</p>` : ''}
          </div>
        `
            : ''
        }

        ${detallesExtra}

        <p style="margin-top: 24px;">Gracias por confiar en nosotros.</p>
      </div>
    </div>
  `;
}

function obtenerHoraSQL(hora) {
  let horaSQL = hora;

  if (hora) {
    const partes = hora.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);

    if (partes) {
      let hh = parseInt(partes[1], 10);
      const mm = partes[2];
      const ampm = partes[3] ? partes[3].toUpperCase() : null;

      if (ampm === 'PM' && hh < 12) hh += 12;
      if (ampm === 'AM' && hh === 12) hh = 0;

      horaSQL = `${String(hh).padStart(2, '0')}:${mm}:00`;
    } else if (/^\d{2}:\d{2}$/.test(hora)) {
      horaSQL = `${hora}:00`;
    }
  }

  return horaSQL;
}

function obtenerDiaSemana(fecha) {
  const [year, month, day] = fecha.split('-').map(Number);
  return new Date(year, month - 1, day).getDay();
}

function normalizarHoraHHMMSS(hora) {
  if (!hora) return null;
  if (/^\d{2}:\d{2}:\d{2}$/.test(hora)) return hora;
  if (/^\d{2}:\d{2}$/.test(hora)) return `${hora}:00`;
  return obtenerHoraSQL(hora);
}

function estaDentroDeRango(hora, inicio, fin) {
  return hora >= inicio && hora <= fin;
}

function buscarClientePorEmail(email) {
  return new Promise((resolve, reject) => {
    if (!email) return resolve(null);

    const sql = 'SELECT * FROM cliente WHERE email = ? LIMIT 1';
    db.query(sql, [email], (err, results) => {
      if (err) return reject(err);
      resolve(results.length > 0 ? results[0] : null);
    });
  });
}

function insertarCliente({ nombres, apellidos, telefono, email, fechaRegistro, passwordHash = '' }) {
  return new Promise((resolve, reject) => {
    const sql = `
      INSERT INTO cliente (nombres, apellidos, telefono, email, password_hash, fecha_registro)
      VALUES (?, ?, ?, ?, ?, ?)
    `;
    db.query(
      sql,
      [nombres, apellidos, telefono, email || null, passwordHash, fechaRegistro],
      (err, result) => {
        if (err) return reject(err);
        resolve(result.insertId);
      }
    );
  });
}

function actualizarClienteBasico(idCliente, { nombres, apellidos, telefono }) {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE cliente
      SET nombres = ?, apellidos = ?, telefono = ?
      WHERE id_cliente = ?
    `;
    db.query(sql, [nombres, apellidos, telefono, idCliente], (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

function insertarDireccion({ idCliente, departamento, ciudad, colonia, direccion_detallada, referencia }) {
  return new Promise((resolve, reject) => {
    const sql = `
      INSERT INTO direccion (id_cliente, departamento, ciudad, colonia, direccion_detallada, referencia)
      VALUES (?, ?, ?, ?, ?, ?)
    `;
    db.query(
      sql,
      [
        idCliente,
        departamento || 'Atlántida',
        ciudad,
        colonia || null,
        direccion_detallada,
        referencia || null
      ],
      (err, result) => {
        if (err) return reject(err);
        resolve(result.insertId);
      }
    );
  });
}

function actualizarDireccionCliente({ idDireccion, idCliente, departamento, ciudad, colonia, direccion_detallada, referencia }) {
  return new Promise((resolve, reject) => {
    const sql = `
      UPDATE direccion
      SET departamento = ?, ciudad = ?, colonia = ?, direccion_detallada = ?, referencia = ?
      WHERE id_direccion = ? AND id_cliente = ?
    `;

    db.query(
      sql,
      [
        departamento || 'Atlántida',
        ciudad,
        colonia || null,
        direccion_detallada,
        referencia || null,
        idDireccion,
        idCliente
      ],
      (err, result) => {
        if (err) return reject(err);
        resolve(result);
      }
    );
  });
}

function insertarReserva({ idCliente, idDireccion, fecha_reserva, horaSQL, comentarios }) {
  return new Promise((resolve, reject) => {
    const sql = `
      INSERT INTO reserva (id_cliente, id_direccion, fecha_reserva, hora, estado_reserva, comentarios)
      VALUES (?, ?, ?, ?, 'Pendiente', ?)
    `;
    db.query(sql, [idCliente, idDireccion, fecha_reserva, horaSQL, comentarios || null], (err, result) => {
      if (err) return reject(err);
      resolve(result.insertId);
    });
  });
}

function obtenerPrecioServicio(id_servicio) {
  return new Promise((resolve, reject) => {
    const sql = 'SELECT precio_base FROM servicio WHERE id_servicio = ? LIMIT 1';
    db.query(sql, [id_servicio], (err, results) => {
      if (err) return reject(err);
      if (!results.length) return reject(new Error('Servicio no encontrado'));
      resolve(results[0].precio_base);
    });
  });
}

function insertarDetalleReserva({ id_reserva, id_servicio, precio }) {
  return new Promise((resolve, reject) => {
    const sql = `
      INSERT INTO detalle_reserva (id_reserva, id_servicio, cantidad, precio_unitario, subtotal)
      VALUES (?, ?, 1, ?, ?)
    `;
    db.query(sql, [id_reserva, id_servicio, precio, precio], (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

function insertarPago({ id_reserva, metodo_pago, monto, fechaPago }) {
  return new Promise((resolve, reject) => {
    const sql = `
      INSERT INTO pago (id_reserva, metodo_pago, monto, estado_pago, fecha_pago)
      VALUES (?, ?, ?, 'Pendiente', ?)
    `;
    db.query(sql, [id_reserva, metodo_pago, monto, fechaPago], (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

function obtenerDisponibilidadPorDia(diaSemana) {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT hora_inicio, hora_fin, activo
      FROM disponibilidad
      WHERE dia_semana = ?
      LIMIT 1
    `;
    db.query(sql, [diaSemana], (err, results) => {
      if (err) return reject(err);
      resolve(results[0] || null);
    });
  });
}

function obtenerDireccionesCliente(idCliente) {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT
        d.id_direccion,
        d.departamento,
        d.ciudad,
        d.colonia,
        d.direccion_detallada,
        d.referencia
      FROM direccion d
      WHERE d.id_cliente = ?
      ORDER BY d.id_direccion DESC
    `;
    db.query(sql, [idCliente], (err, results) => {
      if (err) return reject(err);
      resolve(results);
    });
  });
}

function obtenerDireccionPorId(idDireccion, idCliente) {
  return new Promise((resolve, reject) => {
    const sql = `
      SELECT *
      FROM direccion
      WHERE id_direccion = ? AND id_cliente = ?
      LIMIT 1
    `;
    db.query(sql, [idDireccion, idCliente], (err, results) => {
      if (err) return reject(err);
      resolve(results[0] || null);
    });
  });
}

async function validarDisponibilidad(fecha_reserva, hora) {
  const horaSQL = obtenerHoraSQL(hora);
  const diaSemana = obtenerDiaSemana(fecha_reserva);
  const disponibilidad = await obtenerDisponibilidadPorDia(diaSemana);

  if (!disponibilidad) {
    throw new Error('No hay disponibilidad configurada para ese día');
  }

  if (!disponibilidad.activo) {
    throw new Error('Ese día no está disponible para reservas');
  }

  if (!estaDentroDeRango(horaSQL, disponibilidad.hora_inicio, disponibilidad.hora_fin)) {
    throw new Error(
      `Horario no disponible. Disponible de ${disponibilidad.hora_inicio.slice(0, 5)} a ${disponibilidad.hora_fin.slice(0, 5)}`
    );
  }

  return horaSQL;
}

app.get('/', (req, res) => {
  res.send('API funcionando');
});

app.get('/servicios', (req, res) => {
  const sql = 'SELECT * FROM servicio WHERE activo = true';

  db.query(sql, (err, results) => {
    if (err) {
      console.error('Error servicios:', err);
      return res.status(500).json({ error: 'Error al obtener servicios' });
    }

    res.json(results);
  });
});

app.get('/disponibilidad', (req, res) => {
  const sql = `
    SELECT dia_semana, hora_inicio, hora_fin, activo
    FROM disponibilidad
    ORDER BY dia_semana
  `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error('Error disponibilidad:', err);
      return res.status(500).json({ error: 'Error al obtener disponibilidad' });
    }

    res.json(results);
  });
});

app.post('/admin/login', (req, res) => {
  const { usuario, clave } = req.body;

  if (usuario !== ADMIN_USER || clave !== ADMIN_PASS) {
    return res.status(401).json({ error: 'Credenciales incorrectas' });
  }

  const token = generarToken();
  adminTokens.add(token);

  res.json({
    mensaje: 'Login correcto',
    token
  });
});

app.post('/admin/logout', (req, res) => {
  const authHeader = req.headers.authorization;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    adminTokens.delete(token);
  }

  res.json({ mensaje: 'Sesión cerrada' });
});

app.put('/disponibilidad/:dia', verificarAuth, (req, res) => {
  const { dia } = req.params;
  const { hora_inicio, hora_fin, activo } = req.body;

  const diaNum = Number(dia);

  if (Number.isNaN(diaNum) || diaNum < 0 || diaNum > 6) {
    return res.status(400).json({ error: 'Día no válido' });
  }

  if (!hora_inicio || !hora_fin) {
    return res.status(400).json({ error: 'Debes enviar hora_inicio y hora_fin' });
  }

  const inicio = normalizarHoraHHMMSS(hora_inicio);
  const fin = normalizarHoraHHMMSS(hora_fin);

  if (!inicio || !fin || inicio >= fin) {
    return res.status(400).json({ error: 'Rango de horario no válido' });
  }

  const sql = `
    UPDATE disponibilidad
    SET hora_inicio = ?, hora_fin = ?, activo = ?
    WHERE dia_semana = ?
  `;

  db.query(sql, [inicio, fin, activo !== false, diaNum], (err, result) => {
    if (err) {
      console.error('Error actualizando disponibilidad:', err);
      return res.status(500).json({ error: 'Error al actualizar disponibilidad' });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Día no encontrado en disponibilidad' });
    }

    res.json({ mensaje: 'Disponibilidad actualizada correctamente' });
  });
});

app.get('/reservas', verificarAuth, (req, res) => {
  const sql = `
    SELECT 
      r.id_reserva,
      r.id_cliente,
      r.id_direccion,
      c.nombres,
      c.apellidos,
      c.telefono,
      c.email,
      d.departamento,
      d.ciudad,
      d.colonia,
      d.direccion_detallada,
      d.referencia,
      r.fecha_reserva,
      TIME_FORMAT(r.hora, '%H:%i') AS hora,
      r.estado_reserva,
      r.comentarios,
      p.id_pago,
      p.metodo_pago,
      p.monto,
      p.estado_pago
    FROM reserva r
    INNER JOIN cliente c ON r.id_cliente = c.id_cliente
    INNER JOIN direccion d ON r.id_direccion = d.id_direccion
    LEFT JOIN pago p ON r.id_reserva = p.id_reserva
    ORDER BY r.fecha_reserva DESC, r.hora DESC
  `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error('Error reservas:', err);
      return res.status(500).json({ error: 'Error al obtener reservas' });
    }

    res.json(results);
  });
});

app.get('/reservas/:id', verificarAuth, (req, res) => {
  const { id } = req.params;

  const sql = `
    SELECT 
      r.id_reserva,
      r.id_cliente,
      r.id_direccion,
      c.nombres,
      c.apellidos,
      c.telefono,
      c.email,
      d.departamento,
      d.ciudad,
      d.colonia,
      d.direccion_detallada,
      d.referencia,
      r.fecha_reserva,
      TIME_FORMAT(r.hora, '%H:%i') AS hora,
      r.estado_reserva,
      r.comentarios,
      p.id_pago,
      p.metodo_pago,
      p.monto,
      p.estado_pago
    FROM reserva r
    INNER JOIN cliente c ON r.id_cliente = c.id_cliente
    INNER JOIN direccion d ON r.id_direccion = d.id_direccion
    LEFT JOIN pago p ON r.id_reserva = p.id_reserva
    WHERE r.id_reserva = ?
  `;

  db.query(sql, [id], (err, results) => {
    if (err) {
      console.error('Error reserva por ID:', err);
      return res.status(500).json({ error: 'Error al obtener la reserva' });
    }

    if (results.length === 0) {
      return res.status(404).json({ error: 'Reserva no encontrada' });
    }

    res.json(results[0]);
  });
});

app.put('/reservas/:id/estado', verificarAuth, (req, res) => {
  const { id } = req.params;
  const { estado_reserva } = req.body;

  const estadosValidos = ['Pendiente', 'Aceptada', 'Cancelada', 'Completada'];

  if (!estadosValidos.includes(estado_reserva)) {
    return res.status(400).json({ error: 'Estado no válido' });
  }

  const sqlEstado = `
    SELECT estado_reserva
    FROM reserva
    WHERE id_reserva = ?
  `;

  db.query(sqlEstado, [id], (err, result) => {
    if (err) {
      console.error('Error al consultar estado:', err);
      return res.status(500).json({ error: 'Error al consultar estado' });
    }

    if (result.length === 0) {
      return res.status(404).json({ error: 'Reserva no encontrada' });
    }

    const estadoActual = result[0].estado_reserva;

    if (estadoActual === 'Cancelada' || estadoActual === 'Completada') {
      return res.status(400).json({
        error: 'No se puede modificar una reserva cancelada o completada'
      });
    }

    if (estadoActual === 'Pendiente' && !['Aceptada', 'Cancelada'].includes(estado_reserva)) {
      return res.status(400).json({
        error: 'Desde Pendiente solo puedes Aceptar o Cancelar'
      });
    }

    if (estadoActual === 'Aceptada' && !['Completada', 'Cancelada'].includes(estado_reserva)) {
      return res.status(400).json({
        error: 'Desde Aceptada solo puedes Completar o Cancelar'
      });
    }

    const sqlUpdate = `
      UPDATE reserva
      SET estado_reserva = ?
      WHERE id_reserva = ?
    `;

    db.query(sqlUpdate, [estado_reserva, id], (err, result) => {
      if (err) {
        console.error('Error al actualizar estado:', err);
        return res.status(500).json({ error: 'Error al actualizar estado' });
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Reserva no encontrada' });
      }

      const sqlCorreo = `
        SELECT 
          c.email,
          c.nombres,
          r.fecha_reserva,
          TIME_FORMAT(r.hora, '%H:%i') AS hora
        FROM reserva r
        INNER JOIN cliente c ON r.id_cliente = c.id_cliente
        WHERE r.id_reserva = ?
      `;

      db.query(sqlCorreo, [id], async (errCorreo, dataCorreo) => {
        if (!errCorreo && dataCorreo.length > 0) {
          const cliente = dataCorreo[0];

          if (cliente.email) {
            let titulo = '';
            let mensaje = '';

            if (estado_reserva === 'Aceptada') {
              titulo = 'Tu reserva ha sido aceptada';
              mensaje = 'Te confirmamos que tu reservación ha sido aceptada correctamente.';
            } else if (estado_reserva === 'Cancelada') {
              titulo = 'Tu reserva ha sido cancelada';
              mensaje = 'Te informamos que tu reservación ha sido cancelada.';
            } else if (estado_reserva === 'Completada') {
              titulo = 'Tu servicio ha sido completado';
              mensaje = 'Tu servicio fue marcado como completado. Gracias por confiar en nosotros.';
            } else {
              titulo = 'Actualización de tu reserva';
              mensaje = `El estado de tu reserva cambió a: ${estado_reserva}.`;
            }

            const html = crearPlantillaCorreo({
              nombre: cliente.nombres,
              titulo,
              mensaje,
              fecha: formatearFecha(cliente.fecha_reserva),
              hora: cliente.hora
            });

            await enviarCorreo(cliente.email, titulo, html);
          }
        }

        res.json({ mensaje: 'Estado actualizado correctamente' });
      });
    });
  });
});

app.put('/reservas/:id', verificarAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const {
      nombres,
      apellidos,
      telefono,
      email,
      departamento,
      ciudad,
      colonia,
      direccion_detallada,
      referencia,
      fecha_reserva,
      hora,
      comentarios,
      metodo_pago,
      monto,
      estado_reserva
    } = req.body;

    const estadosValidos = ['Pendiente', 'Aceptada', 'Cancelada', 'Completada'];

    if (!estado_reserva || !estadosValidos.includes(estado_reserva)) {
      return res.status(400).json({ error: 'Estado no válido' });
    }

    const horaSQL = await validarDisponibilidad(fecha_reserva, hora);

    const sqlBuscar = `
      SELECT id_cliente, id_direccion
      FROM reserva
      WHERE id_reserva = ?
    `;

    db.query(sqlBuscar, [id], (err, reservaResult) => {
      if (err) {
        console.error('Error al buscar reserva:', err);
        return res.status(500).json({ error: 'Error al buscar reserva' });
      }

      if (reservaResult.length === 0) {
        return res.status(404).json({ error: 'Reserva no encontrada' });
      }

      const { id_cliente, id_direccion } = reservaResult[0];

      const sqlCliente = `
        UPDATE cliente
        SET nombres = ?, apellidos = ?, telefono = ?, email = ?
        WHERE id_cliente = ?
      `;

      db.query(sqlCliente, [nombres, apellidos, telefono, email || null, id_cliente], (err) => {
        if (err) {
          console.error('Error al actualizar cliente:', err);
          return res.status(500).json({ error: 'Error al actualizar cliente' });
        }

        const sqlDireccion = `
          UPDATE direccion
          SET departamento = ?, ciudad = ?, colonia = ?, direccion_detallada = ?, referencia = ?
          WHERE id_direccion = ?
        `;

        db.query(
          sqlDireccion,
          [
            departamento || 'Atlántida',
            ciudad,
            colonia || null,
            direccion_detallada,
            referencia || null,
            id_direccion
          ],
          (err) => {
            if (err) {
              console.error('Error al actualizar dirección:', err);
              return res.status(500).json({ error: 'Error al actualizar dirección' });
            }

            const sqlReserva = `
              UPDATE reserva
              SET fecha_reserva = ?, hora = ?, estado_reserva = ?, comentarios = ?
              WHERE id_reserva = ?
            `;

            db.query(
              sqlReserva,
              [fecha_reserva, horaSQL, estado_reserva, comentarios || null, id],
              (err) => {
                if (err) {
                  console.error('Error al actualizar reserva:', err);
                  return res.status(500).json({ error: 'Error al actualizar reserva' });
                }

                const sqlPago = `
                  UPDATE pago
                  SET metodo_pago = ?, monto = ?
                  WHERE id_reserva = ?
                `;

                db.query(sqlPago, [metodo_pago, monto, id], async (err) => {
                  if (err) {
                    console.error('Error al actualizar pago:', err);
                    return res.status(500).json({ error: 'Error al actualizar pago' });
                  }

                  if (email) {
                    const detallesExtra = `
                      <div style="margin-top: 20px;">
                        <h4 style="margin-bottom: 10px;">Nuevos detalles de tu reserva</h4>
                        <ul style="padding-left: 20px; line-height: 1.8;">
                          <li><strong>Cliente:</strong> ${nombres} ${apellidos}</li>
                          <li><strong>Teléfono:</strong> ${telefono}</li>
                          <li><strong>Ciudad:</strong> ${ciudad}</li>
                          <li><strong>Dirección:</strong> ${direccion_detallada}</li>
                          <li><strong>Referencia:</strong> ${referencia || 'No especificada'}</li>
                          <li><strong>Fecha:</strong> ${formatearFecha(fecha_reserva)}</li>
                          <li><strong>Hora:</strong> ${hora}</li>
                          <li><strong>Estado:</strong> ${estado_reserva}</li>
                          <li><strong>Método de pago:</strong> ${metodo_pago}</li>
                          <li><strong>Monto:</strong> L. ${parseFloat(monto || 0).toFixed(2)}</li>
                          <li><strong>Comentarios:</strong> ${comentarios || 'Ninguno'}</li>
                        </ul>
                      </div>
                    `;

                    const html = crearPlantillaCorreo({
                      nombre: nombres,
                      titulo: 'Tu reserva ha sido modificada',
                      mensaje: 'Se realizaron cambios en tu reservación. Estos son los detalles actualizados:',
                      fecha: formatearFecha(fecha_reserva),
                      hora,
                      detallesExtra
                    });

                    await enviarCorreo(email, 'Tu reserva ha sido modificada', html);
                  }

                  res.json({ mensaje: 'Reserva actualizada correctamente' });
                });
              }
            );
          }
        );
      });
    });
  } catch (error) {
    console.error('Error en actualización de reserva:', error);
    return res.status(400).json({ error: error.message || 'Error al actualizar reserva' });
  }
});

app.get('/cliente/direcciones', verificarAuthCliente, async (req, res) => {
  console.log('ENTRO A /cliente/direcciones');
  try {
    const direcciones = await obtenerDireccionesCliente(req.idCliente);
    res.json(direcciones);
  } catch (error) {
    console.error('Error obteniendo direcciones:', error);
    res.status(500).json({ error: 'Error al obtener direcciones' });
  }
});

app.post('/cliente/direcciones', verificarAuthCliente, async (req, res) => {
  try {
    const { departamento, ciudad, colonia, direccion_detallada, referencia } = req.body;

    if (!ciudad || !direccion_detallada) {
      return res.status(400).json({ error: 'Ciudad y dirección detallada son obligatorias' });
    }

    const idDireccion = await insertarDireccion({
      idCliente: req.idCliente,
      departamento,
      ciudad,
      colonia,
      direccion_detallada,
      referencia
    });

    res.json({
      mensaje: 'Dirección guardada correctamente',
      id_direccion: idDireccion
    });
  } catch (error) {
    console.error('Error guardando dirección:', error);
    res.status(500).json({ error: 'Error al guardar dirección' });
  }
});

app.put('/cliente/direcciones/:id', verificarAuthCliente, async (req, res) => {
  try {
    const { id } = req.params;
    const { departamento, ciudad, colonia, direccion_detallada, referencia } = req.body;

    if (!ciudad || !direccion_detallada) {
      return res.status(400).json({ error: 'Ciudad y dirección detallada son obligatorias' });
    }

    const direccion = await obtenerDireccionPorId(id, req.idCliente);

    if (!direccion) {
      return res.status(404).json({ error: 'Dirección no encontrada' });
    }

    const result = await actualizarDireccionCliente({
      idDireccion: id,
      idCliente: req.idCliente,
      departamento,
      ciudad,
      colonia,
      direccion_detallada,
      referencia
    });

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'No se pudo actualizar la dirección' });
    }

    res.json({ mensaje: 'Dirección actualizada correctamente' });
  } catch (error) {
    console.error('Error actualizando dirección:', error);
    res.status(500).json({ error: 'Error al actualizar dirección' });
  }
});

app.post('/cliente/agendar', verificarAuthCliente, async (req, res) => {
  try {
    const id_cliente = req.idCliente;

    const {
      nombres,
      apellidos,
      telefono,
      email,
      id_direccion,
      departamento,
      ciudad,
      colonia,
      direccion_detallada,
      referencia,
      fecha_reserva,
      hora,
      comentarios,
      id_servicio: id_servicioRaw,
      metodo_pago,
      monto
    } = req.body;

    const id_servicio = Number(id_servicioRaw);

    if (!fecha_reserva || !hora || !id_servicio || !metodo_pago) {
      return res.status(400).json({ error: 'Faltan datos obligatorios para la reserva' });
    }

    const horaSQL = await validarDisponibilidad(fecha_reserva, hora);

    const sqlUpdateCliente = `
      UPDATE cliente
      SET nombres = COALESCE(NULLIF(?, ''), nombres),
          apellidos = COALESCE(NULLIF(?, ''), apellidos),
          telefono = COALESCE(NULLIF(?, ''), telefono),
          email = COALESCE(NULLIF(?, ''), email)
      WHERE id_cliente = ?
    `;

    db.query(
      sqlUpdateCliente,
      [nombres || '', apellidos || '', telefono || '', email || '', id_cliente],
      async (errUpdate) => {
        if (errUpdate) {
          console.error('Error actualizando cliente:', errUpdate);
          return res.status(500).json({
            error: 'Error al actualizar datos de cliente',
            detalle: errUpdate.sqlMessage || errUpdate.message
          });
        }

        let idDireccionFinal = null;

        if (id_direccion) {
          const direccionExistente = await obtenerDireccionPorId(id_direccion, id_cliente);

          if (!direccionExistente) {
            return res.status(403).json({ error: 'La dirección seleccionada no pertenece al cliente' });
          }

          idDireccionFinal = direccionExistente.id_direccion;
        } else {
          if (!ciudad || !direccion_detallada) {
            return res.status(400).json({ error: 'Debes seleccionar una dirección o ingresar una nueva' });
          }

          idDireccionFinal = await insertarDireccion({
            idCliente: id_cliente,
            departamento,
            ciudad,
            colonia,
            direccion_detallada,
            referencia
          });
        }

        const sqlReserva = `
          INSERT INTO reserva (id_cliente, id_direccion, fecha_reserva, hora, estado_reserva, comentarios)
          VALUES (?, ?, ?, ?, 'Pendiente', ?)
        `;

        db.query(
          sqlReserva,
          [id_cliente, idDireccionFinal, fecha_reserva, horaSQL, comentarios || null],
          (errRes, resultRes) => {
            if (errRes) {
              console.error('Error reserva (cliente/agendar):', errRes);
              return res.status(500).json({
                error: 'Error al guardar reserva',
                detalle: errRes.sqlMessage || errRes.message
              });
            }

            const id_reserva = resultRes.insertId;

            const sqlServicio = `
              SELECT precio_base
              FROM servicio
              WHERE id_servicio = ?
              LIMIT 1
            `;

            db.query(sqlServicio, [id_servicio], (errServ, servicioResult) => {
              if (errServ) {
                console.error('Error servicio (cliente/agendar):', errServ);
                return res.status(500).json({
                  error: 'Error al obtener servicio',
                  detalle: errServ.sqlMessage || errServ.message
                });
              }

              if (!servicioResult.length) {
                return res.status(400).json({ error: 'Servicio no encontrado' });
              }

              const precio = Number(servicioResult[0].precio_base || 0);
              const montoFinal = monto && !isNaN(Number(monto)) ? Number(monto) : precio;

              const sqlDetalle = `
                INSERT INTO detalle_reserva (id_reserva, id_servicio, cantidad, precio_unitario, subtotal)
                VALUES (?, ?, 1, ?, ?)
              `;

              db.query(sqlDetalle, [id_reserva, id_servicio, precio, precio], (errDet) => {
                if (errDet) {
                  console.error('Error detalle (cliente/agendar):', errDet);
                  return res.status(500).json({
                    error: 'Error al guardar detalle',
                    detalle: errDet.sqlMessage || errDet.message
                  });
                }

                const sqlPago = `
                  INSERT INTO pago (id_reserva, metodo_pago, monto, estado_pago, fecha_pago)
                  VALUES (?, ?, ?, 'Pendiente', ?)
                `;

                const fechaPago2 = new Date().toISOString().split('T')[0];

                db.query(
                  sqlPago,
                  [id_reserva, metodo_pago, montoFinal, fechaPago2],
                  (errPago) => {
                    if (errPago) {
                      console.error('Error pago (cliente/agendar):', errPago);
                      return res.status(500).json({
                        error: 'Error al guardar pago',
                        detalle: errPago.sqlMessage || errPago.message
                      });
                    }

                    return res.json({
                      mensaje: 'Reserva creada correctamente',
                      id_reserva
                    });
                  }
                );
              });
            });
          }
        );
      }
    );
  } catch (error) {
    console.error('Error general en /cliente/agendar:', error);
    return res.status(500).json({
      error: error.message || 'Error al crear la reserva'
    });
  }
});

app.delete('/reservas/:id', verificarAuth, (req, res) => {
  const { id } = req.params;

  db.query('DELETE FROM pago WHERE id_reserva = ?', [id], (err) => {
    if (err) {
      console.error('Error al eliminar pago:', err);
      return res.status(500).json({ error: 'Error al eliminar pago' });
    }

    db.query('DELETE FROM detalle_reserva WHERE id_reserva = ?', [id], (err) => {
      if (err) {
        console.error('Error al eliminar detalle_reserva:', err);
        return res.status(500).json({ error: 'Error al eliminar detalle_reserva' });
      }

      db.query('DELETE FROM reserva WHERE id_reserva = ?', [id], (err, result) => {
        if (err) {
          console.error('Error al eliminar reserva:', err);
          return res.status(500).json({ error: 'Error al eliminar reserva' });
        }

        if (result.affectedRows === 0) {
          return res.status(404).json({ error: 'Reserva no encontrada' });
        }

        res.json({ mensaje: 'Reserva eliminada correctamente' });
      });
    });
  });
});


app.post('/cliente/registro', async (req, res) => {
  try {
    const {
      nombres,
      apellidos,
      email,
      telefono,
      password,
      departamento,
      ciudad,
      colonia,
      direccion_detallada,
      referencia
    } = req.body;

    if (!nombres || !apellidos || !email || !telefono || !password) {
      return res.status(400).json({ error: 'Faltan datos obligatorios' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
    }

    const clienteExistente = await buscarClientePorEmail(email);
    const passwordHash = hashPassword(password);
    const fechaRegistro = new Date().toISOString().split('T')[0];

    let idClienteFinal;

    if (clienteExistente) {
      if (clienteExistente.password_hash && clienteExistente.password_hash.trim() !== '') {
        return res.status(400).json({ error: 'El email ya está registrado' });
      }

      await new Promise((resolve, reject) => {
        const sqlUpdate = `
          UPDATE cliente
          SET nombres = ?, apellidos = ?, telefono = ?, password_hash = ?, fecha_registro = ?
          WHERE id_cliente = ?
        `;

        db.query(
          sqlUpdate,
          [nombres, apellidos, telefono, passwordHash, fechaRegistro, clienteExistente.id_cliente],
          (err) => {
            if (err) return reject(err);
            resolve();
          }
        );
      });

      idClienteFinal = clienteExistente.id_cliente;
    } else {
      idClienteFinal = await insertarCliente({
        nombres,
        apellidos,
        telefono,
        email,
        fechaRegistro,
        passwordHash
      });
    }

    if (ciudad && direccion_detallada) {
      await insertarDireccion({
        idCliente: idClienteFinal,
        departamento,
        ciudad,
        colonia,
        direccion_detallada,
        referencia
      });
    }

    const token = generarToken();
    clientTokens.set(token, idClienteFinal);

    res.json({
      mensaje: 'Registro exitoso',
      token,
      idCliente: idClienteFinal
    });
  } catch (err) {
    console.error('Error registrando cliente:', err);
    res.status(500).json({ error: 'Error al registrar cliente' });
  }
});

app.post('/cliente/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email y contraseña requeridos' });
  }

  const passwordHash = hashPassword(password);
  const sql = `
    SELECT id_cliente, nombres, apellidos, password_hash
    FROM cliente
    WHERE email = ?
    LIMIT 1
  `;

  db.query(sql, [email], (err, results) => {
    if (err) {
      console.error('Error login cliente:', err);
      return res.status(500).json({ error: 'Error al verificar credenciales' });
    }

    if (results.length === 0) {
      return res.status(401).json({ error: 'Email o contraseña incorrectos' });
    }

    const cliente = results[0];

    if (!cliente.password_hash || cliente.password_hash !== passwordHash) {
      return res.status(401).json({ error: 'Email o contraseña incorrectos' });
    }

    const token = generarToken();
    clientTokens.set(token, cliente.id_cliente);

    res.json({
      mensaje: 'Login exitoso',
      token,
      idCliente: cliente.id_cliente,
      nombres: cliente.nombres,
      apellidos: cliente.apellidos
    });
  });
});

app.post('/cliente/logout', (req, res) => {
  const authHeader = req.headers.authorization;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    clientTokens.delete(token);
  }

  res.json({ mensaje: 'Sesión cerrada' });
});

app.get('/cliente/reservas', verificarAuthCliente, (req, res) => {
  const idCliente = req.idCliente;

  const sql = `
    SELECT 
      r.id_reserva,
      r.id_direccion,
      r.fecha_reserva,
      TIME_FORMAT(r.hora, '%H:%i') AS hora,
      r.estado_reserva,
      r.comentarios,
      d.departamento,
      d.ciudad,
      d.colonia,
      d.direccion_detallada,
      d.referencia,
      s.nombre_servicio AS servicio_nombre,
      dr.precio_unitario,
      p.id_pago,
      p.metodo_pago,
      p.monto,
      p.estado_pago
    FROM reserva r
    LEFT JOIN direccion d ON r.id_direccion = d.id_direccion
    LEFT JOIN detalle_reserva dr ON r.id_reserva = dr.id_reserva
    LEFT JOIN servicio s ON dr.id_servicio = s.id_servicio
    LEFT JOIN pago p ON r.id_reserva = p.id_reserva
    WHERE r.id_cliente = ?
    ORDER BY r.fecha_reserva DESC, r.hora DESC
  `;

  db.query(sql, [idCliente], (err, results) => {
    if (err) {
      console.error('Error al obtener reservas del cliente:', err);
      return res.status(500).json({
        error: 'Error al obtener reservas',
        detalle: err.sqlMessage || err.message
      });
    }

    res.json(results);
  });
});

app.get('/cliente/reservas/:id', verificarAuthCliente, (req, res) => {
  const { id } = req.params;
  const idCliente = req.idCliente;

  const sql = `
    SELECT 
      r.id_reserva,
      r.id_cliente,
      r.id_direccion,
      r.fecha_reserva,
      TIME_FORMAT(r.hora, '%H:%i') AS hora,
      r.estado_reserva,
      r.comentarios,
      d.departamento,
      d.ciudad,
      d.colonia,
      d.direccion_detallada,
      d.referencia,
      s.nombre_servicio AS servicio_nombre,
      dr.cantidad,
      dr.precio_unitario,
      dr.subtotal,
      p.id_pago,
      p.metodo_pago,
      p.monto,
      p.estado_pago,
      c.nombres,
      c.apellidos,
      c.telefono,
      c.email
    FROM reserva r
    LEFT JOIN direccion d ON r.id_direccion = d.id_direccion
    LEFT JOIN detalle_reserva dr ON r.id_reserva = dr.id_reserva
    LEFT JOIN servicio s ON dr.id_servicio = s.id_servicio
    LEFT JOIN pago p ON r.id_reserva = p.id_reserva
    LEFT JOIN cliente c ON r.id_cliente = c.id_cliente
    WHERE r.id_reserva = ? AND r.id_cliente = ?
    LIMIT 1
  `;

  db.query(sql, [id, idCliente], (err, results) => {
    if (err) {
      console.error('Error al obtener detalle de reserva:', err);
      return res.status(500).json({
        error: 'Error al obtener detalle de reserva',
        detalle: err.sqlMessage || err.message
      });
    }

    if (results.length === 0) {
      return res.status(404).json({ error: 'Reserva no encontrada' });
    }

    res.json(results[0]);
  });
});

app.post('/cliente/reservas/:id/cancelar', verificarAuthCliente, (req, res) => {
  const { id } = req.params;
  const idCliente = req.idCliente;

  const sqlVerificar = 'SELECT estado_reserva, id_cliente FROM reserva WHERE id_reserva = ?';

  db.query(sqlVerificar, [id], (err, results) => {
    if (err) {
      console.error('Error al verificar reserva:', err);
      return res.status(500).json({ error: 'Error al verificar reserva' });
    }

    if (results.length === 0) {
      return res.status(404).json({ error: 'Reserva no encontrada' });
    }

    if (results[0].id_cliente !== idCliente) {
      return res.status(403).json({ error: 'No tienes permiso para cancelar esta reserva' });
    }

    if (results[0].estado_reserva === 'Cancelada' || results[0].estado_reserva === 'Completada') {
      return res.status(400).json({ error: 'No se puede cancelar una reserva ya cancelada o completada' });
    }

    const sqlCancelar = 'UPDATE reserva SET estado_reserva = "Cancelada" WHERE id_reserva = ?';

    db.query(sqlCancelar, [id], async (err) => {
      if (err) {
        console.error('Error al cancelar:', err);
        return res.status(500).json({ error: 'Error al cancelar reserva' });
      }

      const sqlCorreo = `
        SELECT 
          c.email,
          c.nombres,
          r.fecha_reserva,
          TIME_FORMAT(r.hora, '%H:%i') AS hora
        FROM reserva r
        INNER JOIN cliente c ON r.id_cliente = c.id_cliente
        WHERE r.id_reserva = ?
      `;

      db.query(sqlCorreo, [id], async (errCorreo, dataCorreo) => {
        if (!errCorreo && dataCorreo.length > 0) {
          const cliente = dataCorreo[0];
          const html = crearPlantillaCorreo({
            nombre: cliente.nombres,
            titulo: 'Tu reserva ha sido cancelada',
            mensaje: 'Tu reservación ha sido cancelada exitosamente.',
            fecha: formatearFecha(cliente.fecha_reserva),
            hora: cliente.hora
          });
          await enviarCorreo(cliente.email, 'Cancelación de reserva', html);
        }

        res.json({ mensaje: 'Reserva cancelada correctamente' });
      });
    });
  });
});

app.put('/cliente/reservas/:id/reagendar', verificarAuthCliente, async (req, res) => {
  try {
    const { id } = req.params;
    const idCliente = req.idCliente;
    const { fecha_nueva, hora_nueva } = req.body;

    if (!fecha_nueva || !hora_nueva) {
      return res.status(400).json({ error: 'Debes proporcionar nueva fecha y hora' });
    }

    const horaSQL = await validarDisponibilidad(fecha_nueva, hora_nueva);

    const sqlVerificar = 'SELECT estado_reserva, id_cliente FROM reserva WHERE id_reserva = ?';

    db.query(sqlVerificar, [id], (err, results) => {
      if (err) {
        console.error('Error al verificar reserva:', err);
        return res.status(500).json({ error: 'Error al verificar reserva' });
      }

      if (results.length === 0) {
        return res.status(404).json({ error: 'Reserva no encontrada' });
      }

      if (results[0].id_cliente !== idCliente) {
        return res.status(403).json({ error: 'No tienes permiso para reagendar esta reserva' });
      }

      if (results[0].estado_reserva === 'Cancelada' || results[0].estado_reserva === 'Completada') {
        return res.status(400).json({ error: 'No se puede reagendar una reserva cancelada o completada' });
      }

      const sqlUpdate = `
        UPDATE reserva
        SET fecha_reserva = ?, hora = ?
        WHERE id_reserva = ?
      `;

      db.query(sqlUpdate, [fecha_nueva, horaSQL, id], async (err) => {
        if (err) {
          console.error('Error al reagendar:', err);
          return res.status(500).json({ error: 'Error al reagendar reserva' });
        }

        const sqlCorreo = `
          SELECT 
            c.email,
            c.nombres,
            s.nombre_servicio AS servicio_nombre
          FROM reserva r
          INNER JOIN cliente c ON r.id_cliente = c.id_cliente
          INNER JOIN detalle_reserva dr ON r.id_reserva = dr.id_reserva
          INNER JOIN servicio s ON dr.id_servicio = s.id_servicio
          WHERE r.id_reserva = ?
        `;

        db.query(sqlCorreo, [id], async (errCorreo, dataCorreo) => {
          if (!errCorreo && dataCorreo.length > 0) {
            const cliente = dataCorreo[0];
            const html = crearPlantillaCorreo({
              nombre: cliente.nombres,
              titulo: 'Tu reserva ha sido reagendada',
              mensaje: `Tu reservación de ${cliente.servicio_nombre} ha sido reagendada a:`,
              fecha: formatearFecha(fecha_nueva),
              hora: hora_nueva
            });
            await enviarCorreo(cliente.email, 'Reagendamiento de reserva', html);
          }

          res.json({ mensaje: 'Reserva reagendada correctamente' });
        });
      });
    });
  } catch (error) {
    console.error('Error al reagendar reserva:', error);
    return res.status(400).json({ error: error.message || 'Error al reagendar reserva' });
  }
});

app.post('/agendar', async (req, res) => {
  try {
    const {
      nombres,
      apellidos,
      telefono,
      email,
      departamento,
      ciudad,
      colonia,
      direccion_detallada,
      referencia,
      fecha_reserva,
      hora,
      comentarios,
      id_servicio,
      metodo_pago,
      monto
    } = req.body;

    const emailLimpio = email?.trim() || null;
    const fechaRegistro = new Date().toISOString().split('T')[0];
    const fechaPago = fechaRegistro;

    if (!nombres || !apellidos || !telefono || !ciudad || !direccion_detallada || !fecha_reserva || !hora || !id_servicio || !metodo_pago) {
      return res.status(400).json({ error: 'Faltan datos obligatorios para la reserva' });
    }

    const horaSQL = await validarDisponibilidad(fecha_reserva, hora);

    let idCliente;

    if (emailLimpio) {
      const clienteExistente = await buscarClientePorEmail(emailLimpio);

      if (clienteExistente) {
        idCliente = clienteExistente.id_cliente;

        await actualizarClienteBasico(idCliente, {
          nombres,
          apellidos,
          telefono
        });
      } else {
        idCliente = await insertarCliente({
          nombres,
          apellidos,
          telefono,
          email: emailLimpio,
          fechaRegistro,
          passwordHash: ''
        });
      }
    } else {
      idCliente = await insertarCliente({
        nombres,
        apellidos,
        telefono,
        email: null,
        fechaRegistro,
        passwordHash: ''
      });
    }

    const idDireccion = await insertarDireccion({
      idCliente,
      departamento,
      ciudad,
      colonia,
      direccion_detallada,
      referencia
    });

    const idReserva = await insertarReserva({
      idCliente,
      idDireccion,
      fecha_reserva,
      horaSQL,
      comentarios
    });

    const precio = await obtenerPrecioServicio(id_servicio);

    await insertarDetalleReserva({
      id_reserva: idReserva,
      id_servicio,
      precio
    });

    await insertarPago({
      id_reserva: idReserva,
      metodo_pago,
      monto: monto || precio,
      fechaPago
    });

    res.json({
      mensaje: 'Reserva creada correctamente',
      idReserva
    });
  } catch (err) {
    console.error('Error en /agendar:', err);
    res.status(500).json({
      error: err.message || 'Error al guardar la reserva'
    });
  }
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});