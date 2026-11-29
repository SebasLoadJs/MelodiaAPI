-- Correlate newly admitted requests with the v1 request ID; older rows stay NULL.
ALTER TABLE api_usage_reservations
  ADD COLUMN request_id UUID,
  ADD COLUMN http_method TEXT CHECK (http_method IN ('GET','POST','PUT','PATCH','DELETE','HEAD'));
