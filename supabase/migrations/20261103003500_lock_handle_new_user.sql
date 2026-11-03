-- Trigger-only function: nobody should call it through the API.
-- (Triggers keep firing; EXECUTE isn't checked for the inserting role.)
revoke execute on function public.handle_new_user() from public, anon, authenticated;
