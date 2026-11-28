// Conversión del espejo `secop_processes` al formato de fila de Datos Abiertos SECOP II.
export function fromMirror(m) {
  // Las fechas del espejo están en UTC; la fuente usa hora de Colombia sin zona.
  const fmt = (iso) => (iso ? new Date(new Date(iso).getTime() - 5 * 36e5).toISOString().slice(0, 19) : undefined);
  return {
    id_del_proceso: m.id, referencia_del_proceso: m.ref, entidad: m.entity, nit_entidad: m.entity_nit, codigo_entidad: m.entity_code,
    id_del_portafolio: m.portfolio_id, departamento_entidad: m.department, ciudad_entidad: m.city, nombre_del_procedimiento: m.title,
    descripci_n_del_procedimiento: m.description, fase: m.phase, estado_del_procedimiento: m.state, modalidad_de_contratacion: m.modality,
    tipo_de_contrato: m.contract_type, codigo_principal_de_categoria: m.unspsc ? 'V1.' + m.unspsc : undefined, precio_base: String(m.budget || 0),
    fecha_de_publicacion_del: fmt(m.published_at), fecha_de_recepcion_de: fmt(m.deadline), urlproceso: m.url, adjudicado: m.awarded,
  };
}

export const MIRROR_COLS = 'id,ref,entity,entity_nit,entity_code,portfolio_id,department,city,title,description,phase,state,modality,contract_type,unspsc,budget,published_at,deadline,url,awarded,norm';
