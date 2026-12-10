const { validEmail } = require("./application-validation");

const uncertainMessage = "We could not confirm whether the email provider accepted this reply. Check your email service before composing another email, to avoid duplicates.";

function invalid(message, field) {
  return Object.assign(new Error(message), { statusCode: 400, field });
}

function normaliseReply(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !["requestId", "subject", "message"].includes(key))) {
    throw invalid("Send only the reply subject, message and request reference.");
  }
  if (typeof body.requestId !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.requestId)) {
    throw invalid("Start a new reply to generate a valid request reference.", "requestId");
  }
  if (typeof body.subject !== "string" || !body.subject.trim() || body.subject.length > 160 ||
      /[\p{Cc}\u2028\u2029]/u.test(body.subject)) {
    throw invalid("Enter an email subject of up to 160 characters on one line.", "subject");
  }
  if (typeof body.message !== "string" || !body.message.trim() || body.message.length > 5000 ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body.message)) {
    throw invalid("Enter a reply message of up to 5,000 characters.", "message");
  }
  return {
    id: body.requestId.toLowerCase(), subject: body.subject.trim(),
    message: body.message.trim().replace(/\r\n?/g, "\n"),
  };
}

function replyResult(reply) {
  const { id, to, subject, status, createdAt, sentAt } = reply;
  return {
    httpStatus: status === "sending" ? 202 : 200,
    reply: { id, to, subject, status, createdAt, ...(sentAt ? { sentAt } : {}) },
    message: status === "sent"
      ? "Email sent — accepted by the email provider. Inbox delivery is not guaranteed."
      : status === "sending"
        ? "This reply is still processing, or its email status is uncertain. Check the status before composing another email."
        : uncertainMessage,
  };
}

function createEnquiryReplySender(store, mailer) {
  let sending = 0;
  return {
    async send(enquiryId, adminId, body) {
      const details = normaliseReply(body);
      const enquiry = (await store.read()).enquiries.find((item) => item.id === enquiryId);
      if (!enquiry) throw Object.assign(new Error("Enquiry not found."), { statusCode: 404 });
      const previous = enquiry.replies?.find((reply) => reply.id === details.id);
      if (previous) {
        if (previous.subject !== details.subject || previous.message !== details.message) {
          throw Object.assign(new Error("This request reference belongs to a different reply. Compose a new email."), { statusCode: 409 });
        }
        return replyResult(previous);
      }
      if (typeof enquiry.email !== "string" || !validEmail(enquiry.email)) {
        throw invalid("This enquiry does not have a valid customer email address.");
      }
      if (!mailer.configured) {
        throw Object.assign(new Error("Email sending is not configured. Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and MAIL_FROM to the private environment settings."), { statusCode: 503 });
      }
      if (sending >= 4) {
        throw Object.assign(new Error("Email sending is busy. Please try again shortly."), { statusCode: 429 });
      }
      // Save before contacting SMTP. A repeated request must never send twice.
      const claim = await store.update((database) => {
        const current = database.enquiries.find((item) => item.id === enquiryId);
        if (!current) throw Object.assign(new Error("Enquiry not found."), { statusCode: 404 });
        current.replies ||= [];
        const previous = current.replies.find((item) => item.id === details.id);
        if (previous) {
          if (previous.subject !== details.subject || previous.message !== details.message) {
            throw Object.assign(new Error("This request reference belongs to a different reply. Compose a new email."), { statusCode: 409 });
          }
          return { reply: previous, claimed: false };
        }
        if (typeof current.email !== "string" || !validEmail(current.email)) {
          throw invalid("This enquiry does not have a valid customer email address.");
        }
        const reply = {
          ...details, to: current.email, adminId, status: "sending",
          createdAt: new Date().toISOString(),
        };
        current.replies.push(reply);
        return { reply, claimed: true };
      });
      const reply = claim.reply;
      if (!claim.claimed) return replyResult(reply);
      sending++;
      try {
        try {
          await mailer.send({ to: reply.to, subject: reply.subject, text: reply.message });
          reply.status = "sent";
          reply.sentAt = new Date().toISOString();
        } catch {
          // SMTP errors may contain credentials; do not log or return them.
          // A lost acknowledgement can mean the email was accepted already.
          reply.status = "unconfirmed";
        }
        try {
          await store.update((database) => {
            const current = database.enquiries.find((item) => item.id === enquiryId)
              .replies.find((item) => item.id === reply.id);
            Object.assign(current, reply);
          });
        } catch {
          // The durable "sending" record still prevents an automatic resend.
          return replyResult({ ...reply, status: "unconfirmed", sentAt: undefined });
        }
        return replyResult(reply);
      } finally {
        sending--;
      }
    },
  };
}

module.exports = { createEnquiryReplySender };
