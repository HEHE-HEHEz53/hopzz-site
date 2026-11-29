-- 订单过期时间：一人付购买入口约 30 分钟有效
ALTER TABLE opcpay_orders ADD COLUMN expire_at DATETIME;
