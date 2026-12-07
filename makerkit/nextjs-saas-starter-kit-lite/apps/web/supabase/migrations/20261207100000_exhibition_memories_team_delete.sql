-- Gallery / institution team members can moderate (delete) memories on their
-- shows, not just the account owner.

drop policy if exists exhibition_memories_delete_own_or_host on public.exhibition_memories;

create policy exhibition_memories_delete_own_or_host on public.exhibition_memories
    for delete
    to authenticated
    using (
        user_id = (select auth.uid())
        or exists (
            select 1 from public.exhibitions e
            where e.id = exhibition_id
            and public.is_gallery_member_for_exhibition(e.gallery_id)
        )
    );
