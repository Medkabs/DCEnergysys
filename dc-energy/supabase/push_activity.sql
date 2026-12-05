-- Sends a phone or computer alert when a dossier changes hands.
-- The hook secret lives in public.push_hook and is not stored here.
create or replace function public.enqueue_activity_push()
returns trigger
language plpgsql
security definer
set search_path = public, net
as $$
declare
  roles text[] := array[]::text[];
  ids text[] := array[]::text[];
  title text := 'DC Energy';
  body text := 'Nouvelle activité';
  dest text := '/#/dashboard';
  ref text := '';
  secret text;
begin
  if tg_table_name <> 'messages' then
    ref := coalesce(to_jsonb(new)->>'ref', '');
  end if;

  if tg_table_name = 'messages' then
    if tg_op <> 'INSERT' then return new; end if;
    title := 'Nouveau message';
    body := left(coalesce(new.contenu, 'Vous avez un message.'), 140);
    if coalesce(new.channel, '') like 'DM:%' then
      ids := string_to_array(substring(new.channel from 4), '|');
      ids := array_remove(ids, coalesce(new.auteur_id, ''));
    end if;
  elsif tg_op = 'UPDATE' and to_jsonb(new)->>'statut' is not distinct from to_jsonb(old)->>'statut' then
    return new;
  elsif tg_table_name = 'demandes_achat' then
    if new.statut in ('attente_achats', 'consultation_fournisseurs') then roles := array['achats'];
    elsif new.statut in ('attente_dg', 'attente_validation_dg_fournisseur') then roles := array['dg', 'dga', 'administrateur'];
    elsif new.statut = 'attente_validation_fournisseur' then roles := array['controle'];
    elsif new.statut = 'attente_comptable_pm' then roles := array['comptable'];
    end if;
    body := 'Demande ' || ref;
    dest := '/#/attente';
  elsif tg_table_name = 'autorisations_paiement' then
    if new.statut in ('attente_comptable', 'autorisee') then roles := array['comptable'];
    elsif new.statut = 'attente_controle_interne' then roles := array['controle'];
    elsif new.statut = 'attente_dg' then roles := array['dg', 'dga', 'administrateur'];
    elsif new.statut = 'attente_achats_justificatif' then roles := array['achats'];
    end if;
    body := 'Paiement ' || ref;
    dest := '/#/attente';
  elsif tg_table_name = 'commandes_clients' then
    if new.statut = 'attente_operations' then roles := array['operations'];
    elsif new.statut = 'attente_commercial' then roles := array['commercial'];
    elsif new.statut = 'attente_dg_final' then roles := array['dg', 'dga', 'administrateur'];
    elsif new.statut in ('attente_controle_interne_vente', 'attente_controle_seuil', 'attente_controle_bc') then roles := array['controle'];
    elsif new.statut = 'attente_comptable_seuil' then roles := array['comptable'];
    end if;
    body := 'Commande ' || ref;
    dest := '/#/attente';
  elsif tg_table_name = 'conges' then
    if new.statut = 'attente_dg' then roles := array['dg', 'dga', 'rh', 'administrateur'];
    elsif new.statut = 'attente_controle_interne' then roles := array['controle', 'rh'];
    end if;
    body := 'Congé de ' || coalesce(new.employe_nom, ref);
    dest := '/#/rh_conges';
  elsif tg_table_name = 'demandes_impression' then
    if new.statut = 'en_attente' then roles := array['secretariat_general']; end if;
    body := 'Impression ' || ref;
    dest := '/#/sg_impressions';
  end if;

  if coalesce(array_length(roles, 1), 0) = 0 and coalesce(array_length(ids, 1), 0) = 0 then
    return new;
  end if;

  select h.secret into secret from public.push_hook h where h.id = 1;
  if secret is null or secret = '' then return new; end if;

  perform net.http_post(
    url := 'https://pmfkovfzwsokzwucoxzt.supabase.co/functions/v1/notify-activity',
    body := jsonb_build_object('roles', to_jsonb(roles), 'profileIds', to_jsonb(ids), 'title', title, 'body', body, 'url', dest, 'tag', tg_table_name),
    params := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-hook', secret),
    timeout_milliseconds := 20000
  );
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists push_demandes on public.demandes_achat;
create trigger push_demandes after insert or update of statut on public.demandes_achat
for each row execute function public.enqueue_activity_push();

drop trigger if exists push_paiements on public.autorisations_paiement;
create trigger push_paiements after insert or update of statut on public.autorisations_paiement
for each row execute function public.enqueue_activity_push();

drop trigger if exists push_commandes on public.commandes_clients;
create trigger push_commandes after insert or update of statut on public.commandes_clients
for each row execute function public.enqueue_activity_push();

drop trigger if exists push_conges on public.conges;
create trigger push_conges after insert or update of statut on public.conges
for each row execute function public.enqueue_activity_push();

drop trigger if exists push_impressions on public.demandes_impression;
create trigger push_impressions after insert or update of statut on public.demandes_impression
for each row execute function public.enqueue_activity_push();

drop trigger if exists push_messages on public.messages;
create trigger push_messages after insert on public.messages
for each row execute function public.enqueue_activity_push();

grant select, insert, update, delete on public.push_subscriptions to service_role;

notify pgrst, 'reload schema';
