begin;

create or replace function public.enforce_customer_order_threshold_ci()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := public.current_app_role();
  v_encours numeric := 0;
  v_credit numeric := 100000000;
  v_montant numeric := coalesce(new.montant, 0);
  v_engagement numeric;
  v_engagement_text text;
  v_client_params jsonb;
  v_client_found boolean := false;
  v_depasse boolean := false;
begin
  if auth.uid() is null or v_role = 'administrateur' then
    return new;
  end if;

  if new.statut is distinct from 'attente_dg_final' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.statut is not distinct from old.statut then
      return new;
    end if;
  end if;

  if new.client is not null then
    select coalesce(c.encours, 0), coalesce(c.seuil_credit, 0)
      into v_encours, v_credit
    from public.clients c
    where c.nom = new.client
      and c.filiale = new.filiale
    order by c.created_at desc
    limit 1;

    v_client_found := found;
  end if;

  if not v_client_found then
    v_encours := 0;
    v_credit := 100000000;
  end if;

  begin
    select pg.valeur::jsonb
      into v_client_params
    from public.parametres_groupe pg
    where pg.cle = 'dce_clients_parametres'
    limit 1;
  exception
    when invalid_text_representation then
      raise exception 'Les paramètres de seuils clients sont invalides; la commande ne peut pas être transmise au DG.';
  end;

  if new.client is not null
     and jsonb_typeof(v_client_params -> new.client) = 'object' then
    v_engagement_text := v_client_params #>> array[new.client, 'seuilEngagement'];
  end if;

  if nullif(btrim(v_engagement_text), '') is not null then
    begin
      v_engagement := btrim(v_engagement_text)::numeric;
    exception
      when invalid_text_representation or numeric_value_out_of_range then
        raise exception 'Le seuil d''engagement personnalisé du client "%" est invalide.', new.client;
    end;
  end if;

  v_depasse :=
    (v_encours + v_montant > v_credit)
    or (coalesce(v_engagement, 0) > 0 and v_montant > v_engagement);

  if v_depasse then
    if tg_op = 'INSERT' then
      raise exception 'La commande dépasse un seuil client; une validation préalable du Contrôle Interne est requise.';
    elsif old.statut is distinct from 'attente_operations'
       or old.controle_seuil_valide_par is null
       or old.controle_seuil_valide_le is null then
      raise exception 'La commande dépasse un seuil client; transmettez-la au statut attente_controle_seuil et faites-la valider par le Contrôle Interne avant le DG.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_customer_order_threshold_ci on public.commandes_clients;
create trigger trg_customer_order_threshold_ci
  before insert or update on public.commandes_clients
  for each row
  execute function public.enforce_customer_order_threshold_ci();

commit;
