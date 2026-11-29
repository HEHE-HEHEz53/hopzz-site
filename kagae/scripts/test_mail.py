"""测试 SMTP 发信（打印真实 SMTP 错误）。"""
import smtplib
import sys
import traceback

sys.path.insert(0, "/opt/kagae")
from shared import config

print("mail mode:", config.MAIL_MODE)
print("host:", config.MAIL_HOST, config.MAIL_PORT, "ssl:", config.MAIL_USE_SSL)
print("user:", config.MAIL_USER)
print("from:", config.MAIL_FROM_ADDR)

from email.header import Header
from email.mime.text import MIMEText
from email.utils import formataddr

msg = MIMEText("这是一封来自 Kagae 的测试邮件。", "plain", "utf-8")
msg["Subject"] = str(Header("HOPZZ 账户安全中心 · 测试邮件", "utf-8"))
msg["From"] = formataddr((config.MAIL_FROM_NAME, config.MAIL_FROM_ADDR))
msg["To"] = "hehez53@foxmail.com"

try:
    smtp = smtplib.SMTP_SSL(config.MAIL_HOST, config.MAIL_PORT, timeout=20)
    smtp.set_debuglevel(0)
    smtp.login(config.MAIL_USER, config.MAIL_PASSWORD)
    smtp.sendmail(config.MAIL_FROM_ADDR, ["hehez53@foxmail.com"], msg.as_string())
    smtp.quit()
    print("SEND_OK")
except Exception:
    print("SEND_FAILED")
    traceback.print_exc()
