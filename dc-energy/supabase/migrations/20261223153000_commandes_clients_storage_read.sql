BEGIN;

DROP POLICY IF EXISTS dce_commandes_clients_read
ON storage.objects;

CREATE POLICY dce_commandes_clients_read
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'documents'
  AND (storage.foldername(name))[1] = 'commandes-clients'
  AND public.current_app_scope() = 'dcenergy'
  AND public.current_app_role() = ANY (
    ARRAY[
      'commercial',
      'comptable',
      'comptabilite',
      'operations',
      'directeur_operations'
    ]::text[]
  )
);

COMMIT;
