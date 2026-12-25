-- 00056: a guest profile stops counting as a guest once anyone has signed in to it.
--
-- get_profile_identity_by_email (00021) treated a profile as an unclaimed
-- guest while its auth user had no password. A guest who later signs in with
-- Google or Apple still has no password, so express booking kept treating
-- that account as a guest. An account someone has signed in to is now an
-- existing account: express booking sends the emailed sign-in link instead.
--
-- Same signature, so the existing grants (service role only) are kept.

CREATE OR REPLACE FUNCTION get_profile_identity_by_email(p_email TEXT)
RETURNS TABLE (profile_id UUID, is_guest BOOLEAN)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT p.id,
         (p.is_guest
          AND COALESCE(u.encrypted_password, '') = ''
          AND u.last_sign_in_at IS NULL) AS is_guest
  FROM profiles p
  LEFT JOIN auth.users u ON u.id = p.id
  WHERE LOWER(p.email) = LOWER(p_email)
  LIMIT 1;
$$;

COMMENT ON FUNCTION get_profile_identity_by_email(TEXT) IS
  'Indexed, case-insensitive email to profile lookup for express booking. is_guest is true only while the auth user has no password and has never signed in. Service-role only.';
