begin;

drop trigger if exists trg_garde_controle_gapd
on public.gapd_dossiers;

commit;
