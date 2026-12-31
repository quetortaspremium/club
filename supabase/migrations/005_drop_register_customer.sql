-- The published page registers through join_club; the old entry point still accepted ID numbers.
-- Applied to the live project as 006_drop_register_customer.
drop function public.register_customer(text, text, text, int, int, boolean, boolean, text);
