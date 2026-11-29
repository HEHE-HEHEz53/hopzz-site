-- 每个 Token 的概率偏置（OpenAI logit_bias 语义：token id -> -100..100）
ALTER TABLE models ADD COLUMN logit_bias TEXT NOT NULL DEFAULT '{}';