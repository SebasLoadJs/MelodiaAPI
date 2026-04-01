-- 0005_adjust_plan_limits

-- Adjust request limits to requested values.
UPDATE api_plans SET monthly_request_limit = 500, updated_at = now() WHERE id = 'free';
UPDATE api_plans SET monthly_request_limit = 1500, updated_at = now() WHERE id = 'pro';
