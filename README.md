# Wedding RSVP on Supabase

Supabase hosts Postgres, Auth, the private gallery bucket, and the Wedding Edge Function. The `dashboard/` folder is a static admin app that can be served at the root of an admin host or at `/admin/` on the eventual wedding domain.

## Run locally

Install Docker, the Supabase CLI, and Node 18 or later. From this directory:

```sh
cp supabase/functions/.env.local.example supabase/functions/.env
chmod 600 supabase/functions/.env
sed '/^WEDDING_INVITATION_KEY=/d' supabase/functions/.env.local.example > supabase/functions/.env
printf 'WEDDING_INVITATION_KEY=%s\n' "$(openssl rand -hex 32)" >> supabase/functions/.env
supabase start
```

Keep the local variable output on your machine. Set `SUPABASE_URL` to `http://127.0.0.1:55421`, load the local service-role key into `SUPABASE_SERVICE_ROLE_KEY`, and set `WEDDING_LOCAL_ADMIN_PASSWORD` to a temporary password. Then run:

```sh
node scripts/provision-admin.mjs local courtneybarrios tester@example.com
python3 -m http.server 8766 --bind 127.0.0.1 --directory dashboard
```

Open [the local dashboard](http://127.0.0.1:8766/) and sign in as the local user. The local provisioner confirms the email inside the loopback Auth service. It sends no email. Use `supabase functions serve wedding --env-file supabase/functions/.env` if you need to reload changes to the function in a running stack.

## Deploy

1. Create a Supabase project and link it with `supabase link --project-ref YOUR_PROJECT_REF`. Apply the schema with `supabase db push`.
2. Set the exact dashboard and future guest-site origins with `supabase secrets set WEDDING_ALLOWED_ORIGINS=https://your-wedding-domain.example`. Set a stable `WEDDING_INVITATION_KEY` secret generated with `openssl rand -hex 32` for admin QR reprinting. Save the key in the deployment secret store and back it up separately from the database. Deploy with `supabase functions deploy wedding`. The function has its gateway JWT check disabled so invite-code and public requests can enter. Every admin route except login verifies the Supabase user JWT and the wedding admin binding inside the function. Login checks the same binding before returning a token.
3. Publish the dashboard on an HTTPS host. The static build writes the production configuration and security headers to `dist/`. Serve the admin at `/admin/` if publishing alongside the future wedding site.
4. Disable public sign-ups in the hosted Supabase Auth settings. Set the dashboard as the Auth Site URL and add its exact URL to the Auth redirect allowlist. Configure custom SMTP before sending external invitations. Set the Auth minimum password length to at least 16, matching the dashboard.
5. Update `public.wedding_settings` in Supabase to set the RSVP deadline and meal choices. Verify sign-in, photo draft and publication access, a test invitation's RSVP, CSV export, and an invite email on the hosted setup.

### Shared admins

The migrations reserve `courtneybarrios`, `christopherbolivar`, `davidaltuve`, and `fefe` as admin slots. Each slot grants the same access to the shared dashboard once linked to its own Supabase Auth user. Invitations, RSVPs, and wedding content are shared across all active admins.

Keep `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in a trusted shell. To send a production invitation and bind the resulting user:

```sh
node scripts/provision-admin.mjs invite courtneybarrios person@example.com https://your-wedding-domain.example/admin/
```

For accounts already created in Supabase Auth, use `node scripts/provision-admin.mjs bind HANDLE AUTH_USER_ID`. This also works if you prefer to invite through the Supabase Dashboard. Each person signs in with their own Supabase Auth identity. Leave unassigned slots empty until those admins have accounts. To reassign a slot, set that slot's `user_id` to null in the trusted Supabase dashboard before linking the new person. Revoking that binding immediately removes dashboard access.

## API for the future guest site

The function base is `https://YOUR_PROJECT_REF.supabase.co/functions/v1/wedding`. Prepend it to these paths, including any relative media or calendar path returned by the API.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/health` | Database-backed health check |
| GET | `/api/wedding` | Public wedding sections, calendar links, RSVP cutoff |
| GET | `/api/wedding/calendar.ics` | iCalendar download once start and end dates are configured |
| GET | `/api/wedding/images/{id}` | Published gallery photo |
| GET | `/api/rsvp` | Load one guest and their optional plus-one with `Authorization: Bearer <invitation-code>` |
| PUT | `/api/rsvp` | Save the guest's RSVP and any plus-one response with the same authorization |

Example RSVP body. Use the guest IDs returned by GET.

```json
{
  "guests": [
    { "id": 1, "attending": true, "meal": "Vegetarian", "dietary": "Peanut allergy" },
    { "id": 2, "attending": true, "companionName": "Sam Rivera" }
  ]
}
```

Include one answer per guest or reserved plus-one on the attending path. For an individual invitation, the declining and tentative paths submit only the named guest’s response. Use `status` with `attending`, `declined`, or `tentative`. Include `reason` for a named guest who declines or is tentative, and for a tentative plus-one. The reason appears to admins and in the CSV. The deadline applies to revisions as well as initial responses. Invitation codes are stored as hashes. An archived invitation keeps its response and notes, appears under the Archived filter and in CSV, and can be restored with the same code. An invitation's code stays the same for its lifetime. Permanent deletion is separate and requires reviewing the invitation and typing `DELETE`.

## Dashboard endpoints

Admin requests carry the Supabase access token as a bearer token.

| Method | Path | Behavior |
| --- | --- | --- |
| POST | `/api/admin/login` | Exchange an authorized admin's email and password for a session |
| GET | `/api/admin/session` | Confirm admin access and return the handle |
| POST | `/api/admin/logout` | End the local Auth session |
| PUT | `/api/admin/password` | Set a password using an authenticated invite or recovery session |
| GET / POST | `/api/admin/invitations` | List invitations or create one with `{guestName, displayName?, plusOne, hasUnit?, mailingAddress}` |
| PATCH | `/api/admin/invitations/{id}` | Rename, set or clear a display name, archive or restore |
| GET / PUT | `/api/admin/invitations/{id}/guests/{guestId}/mailing-address` | View or save a guest’s private mailing address |
| GET / POST | `/api/admin/invitations/{id}/code` | Re-open the permanent invitation code or save an older invitation's matching original code for printing |
| DELETE | `/api/admin/invitations/{id}` | Permanently delete the invitation and guest responses. Requires its current name and `phrase: "DELETE"`. |
| GET | `/api/admin/export.csv` | Export one named guest per row with mailing address, invitation details, and RSVP answers |
| POST | `/api/admin/export.pdf` | Download Slim or Extended guest cards with uploaded portraits using `{mode, invitationIds}` |
| GET | `/api/admin/content` | Load wedding content and editor fields |
| PUT | `/api/admin/content/{section}` | Save a wedding section |
| POST | `/api/admin/images` | Upload raw JPEG, PNG, GIF or WebP bytes, up to 8 MiB |
| GET | `/api/admin/images/{id}` | Preview a draft or published photo |

The public content keys are `hero`, `story`, `schedule`, `venue`, `gallery`, `gifts`, `dressCode`, `faq`, `saveTheDate`, and `rsvp`. The Hero wedding date and time drives the countdown. The site can display the location from Venue Details. Set the wedding event’s end date and time under Save the Date to enable Google Calendar, Apple Calendar, and Outlook links. Each schedule entry also supports an optional end date and time. The full story editor saves sanitized HTML, including headings, lists, links, and HTTPS images. Drop or select multiple photos in the gallery, then add alt text and captions to individual photos. Uploads stay private until the gallery section is saved.

For recovery, back up both Postgres and the gallery bucket. A database restore preserves gallery references. Restore the corresponding objects from a bucket backup as well.

[Supabase Edge Function secrets](https://supabase.com/docs/guides/functions/secrets) · [Supabase Auth user invitations](https://supabase.com/docs/guides/auth/users) · [Supabase database security](https://supabase.com/docs/guides/database/secure-data)


## Guest QR codes

Expand a guest invitation and click **Show QR**. With an empty `WEDDING_RSVP_URL` build variable, the dashboard shows a downloadable preview QR that encodes the permanent code as plain text. Keep those previews for testing. When the guest RSVP page is ready, set `WEDDING_RSVP_URL` to its HTTPS invitation route prefix, such as `https://altuve.chrisbolivar.dev/invites/`. The dashboard appends the permanent code to the path. The guest page reads it and passes it as a bearer token to the API.

The database stores a hash for guest lookup and an AES-GCM encrypted copy for authenticated admin reprints. If an invitation predates encrypted storage, enter its saved original code when prompted. The API checks it against the original hash before saving it; it never changes the invitation code. If that earlier code was never saved, it cannot be recovered from the hash.

## Cloudflare Pages Git deployment

Connect the GitHub repository to a new Cloudflare Pages project. Choose `main` for production and use these settings:

| Setting | Value |
| --- | --- |
| Framework preset | None |
| Build command | `node scripts/build-dashboard.mjs` |
| Build output directory | `dist` |
| Root directory | Repository root |
| `WEDDING_SUPABASE_URL` | `https://qfretwtxfkrofoqrkrly.supabase.co` |
| `WEDDING_RSVP_URL` | Optional. Set to the guest RSVP page's HTTPS URL once published. |

The Supabase project URL is public. The static build uses no server-side keys. After the first Pages deployment, add its exact HTTPS origin to `WEDDING_ALLOWED_ORIGINS` in the Supabase Edge Function secrets. Set the Pages URL as the Auth Site URL and add it to the allowed redirect URLs before provisioning hosted admins. Keep public sign-ups disabled.

[Cloudflare Pages Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/)

## Guest frontend skeleton

The guest site is in the separate `ChristopherBolivar/altuve-wedding-frontend`
repository. It calls `GET /api/invites/name` with the permanent code as a bearer
token. The response contains only the invited guest’s optional display name, falling back to their full name. The lookup rejects
database row IDs and archived invitations.

Set `WEDDING_GUEST_ORIGINS` to the guest site's exact HTTPS origin. This origin
can call the name lookup. The admin dashboard uses `WEDDING_ALLOWED_ORIGINS`.

Enter a complete mailing address in **New invitation** with street, city, state or region, postal code, and country. Enter an apartment, suite, or unit when applicable. Choose the relationship, languages spoken, and plus-one allowance. The role defaults to Guest and the display name defaults to the guest name. Select the preferred language when both English and Spanish are spoken. **Show QR** opens a dialog for the invitation link, code, and downloadable QR. To see guest details, expand the invitation in **Guest list**. Choose **Edit** to unlock the name, display name, and mailing address for that guest, then save or cancel. Addresses are available only to authenticated wedding admins. Pagination controls appear at 10 or more matching invitations. The guest list shows 25 invitations per page by default and offers 10 or 50. Search and filter apply across the full list.

### Guest wishes and profile photo

The invitation page uses its permanent bearer code to load and save the RSVP
and private wish. The profile photo is optional and belongs to that invitation.
The dashboard displays the wish when an admin expands the invitation.

- `GET / PUT /api/invites/wishes` reads or saves `{message, publicConsent}` up to 1,000 characters. Consent defaults to false, including for messages saved before the public-display notice.
- `GET / PUT / DELETE /api/invites/profile-photo` reads, replaces or removes the
  invitation’s JPEG, PNG, GIF or WebP profile photo, up to 4 MiB.
- `GET /api/admin/invitations/{id}/wish` reads the message for an authenticated admin.

## RSVP builder and invitation details

Open **RSVP builder** to edit the existing conversation. Drag custom sections
between RSVP and Wishes and selfie. Drag fields into a section or use the move
buttons to reorder them. Attendance starts the RSVP section. Expand the attendance paths to see the follow-ups and confirmation for each answer. Wishes and selfie finish the attending path. Declined and tentative responses finish after their applicable follow-ups.

Use **Add fields**, the **Form canvas**, and **Field settings** to add short text, long text, radio, or checkbox fields. Change attendance option labels without changing their RSVP status. Use **Logic** to show a field for an attendance path or an earlier radio or checkbox answer in the same section. Fields in the RSVP section are asked per invited guest. Fields in
custom sections appear once per invitation. Use the preview to check the paths,
then save a private draft or publish it to guest links. **Form settings** edits shared labels and confirmation copy, **Buttons** edits a single step, and **Version history** loads published versions back into the editor for review. Guests are asked to reload
if the published form changes before they submit. Admins can see additional
answers when they expand an invitation.

**New invitation** also records an optional private relationship and wedding
party role. Select Bride, Groom, or Both for an entered relationship. Both fields
support an Other write-in.
