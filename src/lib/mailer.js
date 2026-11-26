'use strict';
/**
 * Email notifications. Uses SMTP settings from environment variables; when SMTP is not configured
 * (e.g. local development) messages are printed to the server console instead of being sent.
 */
const nodemailer = require('nodemailer');
const config = require('../config');
const settings = require('./settings');
const h = require('./helpers');

let transport = null;
const configured = () => Boolean(config.smtp.host);

function getTransport() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    });
  }
  return transport;
}

async function send({ to, subject, text }) {
  if (!to) return;
  if (!configured()) {
    if (!config.isProd) console.log(`\n[mail:dev] To: ${to}\nSubject: ${subject}\n${text}\n`);
    return;
  }
  try {
    await getTransport().sendMail({ from: config.smtp.from, to, subject, text });
  } catch (err) {
    console.error('[mail] send failed:', err.message);
  }
}

function orderPlaced(order) {
  const site = settings.get('site_name');
  const lines = order.items.map((i) => `- ${i.name_en}${i.variant_label ? ' (' + i.variant_label + ')' : ''} x${i.quantity} = ${h.money(i.line_total, 'en')}`).join('\n');
  const body = `Order ${order.order_number}\n\n${lines}\n\nSubtotal: ${h.money(order.subtotal, 'en')}\nDelivery: ${h.money(order.shipping_fee, 'en')}\nDiscount: ${h.money(order.discount + order.points_discount, 'en')}\nTotal: ${h.money(order.total, 'en')}\nPayment: ${order.payment_method.toUpperCase()}\n\nDeliver to: ${order.customer_name}, ${order.customer_phone}\n${order.ship_address}, ${order.ship_area}, ${order.ship_district}\n\nTrack: ${config.baseUrl}/track?order=${order.order_number}`;
  send({ to: order.customer_email, subject: `${site}: order ${order.order_number} received`, text: `Thank you for shopping with ${site}!\n\n${body}` });
  send({ to: settings.get('email'), subject: `New order ${order.order_number} (${h.money(order.total, 'en')})`, text: body });
}

function passwordReset(user, link) {
  send({
    to: user.email,
    subject: `${settings.get('site_name')}: reset your password`,
    text: `Hello ${user.name},\n\nUse this link within 1 hour to set a new password:\n${link}\n\nIf you did not request this, you can ignore this email.`,
  });
}

module.exports = { configured, send, orderPlaced, passwordReset };
