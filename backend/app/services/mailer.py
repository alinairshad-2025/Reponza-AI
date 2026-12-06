"""Sends the password-reset email. Without SMTP settings (the normal case while developing) the email is
printed in the backend terminal instead, so the reset link can be copied from there."""
import logging
import smtplib
from email.message import EmailMessage

from app import config

log = logging.getLogger("reponza.mail")


def send_email(to: str, subject: str, body: str) -> None:
    if not config.SMTP_HOST:
        log.warning("Email is not set up (SMTP_HOST is empty), so this message was NOT sent. It would have said:\n"
                    "To: %s\nSubject: %s\n\n%s", to, subject, body)
        return
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = config.SMTP_FROM, to, subject
    msg.set_content(body)
    try:
        with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=15) as smtp:
            smtp.starttls()
            if config.SMTP_USER:
                smtp.login(config.SMTP_USER, config.SMTP_PASSWORD)
            smtp.send_message(msg)
    except Exception:  # runs in the background: never let a mail problem crash the request
        log.exception("Could not send the email to %s", to)
