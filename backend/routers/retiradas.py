from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import text
from typing import List
from datetime import datetime

from database import get_db
from models.retiradas import RetiradaModel, RetiradaPedidoModel
from schemas.retiradas import (
    RetiradaCreate, RetiradaResponse,
    RetiradaPedidoCreate, RetiradaPedidoResponse,
    RetiradaPedidoDetailUpdate, RetiradaBase
)
from core.deps import get_current_user
from models.usuario import UsuarioModel
from services.auditoria_service import gerar_snapshot_retirada

router = APIRouter(
    prefix="/api/retiradas",
    tags=["retiradas"],
    responses={404: {"description": "Not found"}},
)

@router.post("", response_model=RetiradaResponse, status_code=status.HTTP_201_CREATED)
def create_retirada(retirada: RetiradaCreate, db: Session = Depends(get_db)):
    # Valida se já existe retirada com este número (se informado manualmente)
    num_ret = retirada.numero_retirada.strip() if (retirada.numero_retirada and retirada.numero_retirada.strip()) else None
    if num_ret:
        db_ret = db.query(RetiradaModel).filter(RetiradaModel.numero_retirada == num_ret).first()
        if db_ret:
            raise HTTPException(status_code=400, detail="Número de retirada já existe")

    db_ret = RetiradaModel(
        nome_retirada=retirada.nome_retirada,
        numero_retirada=num_ret,
        data_retirada=retirada.data_retirada
    )
    db.add(db_ret)
    db.flush()

    if not db_ret.numero_retirada:
        db_ret.numero_retirada = str(db_ret.id)
    if not db_ret.nome_retirada:
        db_ret.nome_retirada = db_ret.numero_retirada

    db.commit()
    db.refresh(db_ret)

    if retirada.pedidos:
        for p in retirada.pedidos:
            item = RetiradaPedidoModel(
                id_retirada=db_ret.id,
                numero_pedido=p.numero_pedido,
                observacoes=p.observacoes,
                retirada_tipo=p.retirada_tipo,
                retirada_nome_terceiro=p.retirada_nome_terceiro,
                retirada_veiculo_modelo=p.retirada_veiculo_modelo,
                retirada_veiculo_placa=p.retirada_veiculo_placa,
                retirada_horario=p.retirada_horario
            )
            db.add(item)
        db.commit()
        db.refresh(db_ret)

    return db_ret

@router.get("", response_model=List[RetiradaResponse])
def list_retiradas_ativas(db: Session = Depends(get_db)):
    retiradas = db.query(RetiradaModel).filter(
        (RetiradaModel.is_historico == False) | (RetiradaModel.is_historico == None)
    ).all()
    
    return retiradas

@router.get("/historico", response_model=List[RetiradaResponse])
def list_retiradas_historico(db: Session = Depends(get_db)):
    retiradas = db.query(RetiradaModel).filter(
        RetiradaModel.is_historico == True
    ).all()
        
    return retiradas

@router.get("/{id}", response_model=RetiradaResponse)
def get_retirada(id: int, db: Session = Depends(get_db)):
    db_ret = db.query(RetiradaModel).filter(RetiradaModel.id == id).first()
    if not db_ret:
        raise HTTPException(status_code=404, detail="Retirada não encontrada")
    return db_ret

@router.put("/{id}", response_model=RetiradaResponse)
def update_retirada(id: int, upd: RetiradaBase, db: Session = Depends(get_db)):
    db_ret = db.query(RetiradaModel).filter(RetiradaModel.id == id).first()
    if not db_ret:
        raise HTTPException(status_code=404, detail="Retirada não encontrada")
        
    if upd.nome_retirada is not None: db_ret.nome_retirada = upd.nome_retirada
    if upd.numero_retirada is not None: db_ret.numero_retirada = upd.numero_retirada
    if upd.data_retirada is not None: db_ret.data_retirada = upd.data_retirada
    
    db_ret.data_update = datetime.utcnow()
    db.commit()
    db.refresh(db_ret)
    return db_ret

@router.delete("/{id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_retirada(id: int, db: Session = Depends(get_db)):
    db_ret = db.query(RetiradaModel).filter(RetiradaModel.id == id).first()
    if not db_ret:
        raise HTTPException(status_code=404, detail="Retirada não encontrada")
    db.delete(db_ret)
    db.commit()
    return None

@router.post("/{id}/pedidos", response_model=RetiradaPedidoResponse)
def add_pedido_retirada(id: int, p: RetiradaPedidoCreate, db: Session = Depends(get_db)):
    db_ret = db.query(RetiradaModel).filter(RetiradaModel.id == id).first()
    if not db_ret:
        raise HTTPException(status_code=404, detail="Retirada não encontrada")
        
    item = RetiradaPedidoModel(
        id_retirada=id,
        numero_pedido=p.numero_pedido,
        observacoes=p.observacoes,
        retirada_tipo=p.retirada_tipo,
        retirada_nome_terceiro=p.retirada_nome_terceiro,
        retirada_veiculo_modelo=p.retirada_veiculo_modelo,
        retirada_veiculo_placa=p.retirada_veiculo_placa,
        retirada_horario=p.retirada_horario
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item

@router.delete("/pedidos/{id_pedido_retirada}", status_code=status.HTTP_204_NO_CONTENT)
def remove_pedido_retirada(id_pedido_retirada: int, db: Session = Depends(get_db)):
    item = db.query(RetiradaPedidoModel).filter(RetiradaPedidoModel.id == id_pedido_retirada).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item de retirada não encontrado")
    db.delete(item)
    db.commit()
    return None

@router.put("/pedidos/{id_pedido_retirada}", response_model=RetiradaPedidoResponse)
def update_pedido_retirada(id_pedido_retirada: int, upd: RetiradaPedidoDetailUpdate, db: Session = Depends(get_db)):
    item = db.query(RetiradaPedidoModel).filter(RetiradaPedidoModel.id == id_pedido_retirada).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item de retirada não encontrado")
        
    if upd.retirada_tipo is not None: item.retirada_tipo = upd.retirada_tipo
    if upd.retirada_nome_terceiro is not None: item.retirada_nome_terceiro = upd.retirada_nome_terceiro
    if upd.retirada_veiculo_modelo is not None: item.retirada_veiculo_modelo = upd.retirada_veiculo_modelo
    if upd.retirada_veiculo_placa is not None: item.retirada_veiculo_placa = upd.retirada_veiculo_placa
    if upd.retirada_horario is not None: item.retirada_horario = upd.retirada_horario
    if upd.observacoes is not None: item.observacoes = upd.observacoes
    
    db.commit()
    db.refresh(item)
    return item

@router.get("/{id}/pedidos-detalhes")
def get_retirada_pedidos_detalhes(id: int, db: Session = Depends(get_db)):
    db_ret = db.query(RetiradaModel).filter(RetiradaModel.id == id).first()
    if not db_ret:
        raise HTTPException(status_code=404, detail="Retirada não encontrada")
        
    sql = text("""
        SELECT 
            rp.id AS id_carga_pedido,
            rp.numero_pedido,
            NULL AS ordem_carregamento,
            p.id_pedido,
            p.codigo_cliente,
            COALESCE(c.cadastro_nome_cliente, p.cliente) AS cliente_nome,
            c.cadastro_nome_fantasia as nome_fantasia,
            p.status,
            p.fornecedor,
            'RETIRADA' as modalidade,
            CAST(COALESCE(pb.peso_liquido_total, p.peso_total_kg, 0) AS FLOAT) AS peso_total,
            CAST(COALESCE(pb.peso_bruto_total, pb.peso_liquido_total, p.peso_total_kg, 0) AS FLOAT) AS peso_bruto_total,
            c.entrega_municipio AS municipio,
            c.entrega_rota_principal AS rota_principal,
            c.entrega_rota_aproximacao AS rota_aproximacao,
            rp.observacoes,
            rp.retirada_tipo,
            rp.retirada_nome_terceiro,
            rp.retirada_veiculo_modelo,
            rp.retirada_veiculo_placa,
            rp.retirada_horario
        FROM tb_retiradas_pedidos rp
        JOIN tb_pedidos p ON rp.numero_pedido = p.id_pedido::text
        LEFT JOIN (
             SELECT 
                 i.id_pedido,
                 SUM(i.quantidade * COALESCE(CAST(prod.peso AS FLOAT), 0)) as peso_liquido_total,
                 SUM(i.quantidade * COALESCE(CAST(prod.peso_bruto AS FLOAT), CAST(prod.peso AS FLOAT), 0)) as peso_bruto_total
             FROM tb_pedidos_itens i
             LEFT JOIN (
                 SELECT codigo_supra, MAX(CAST(peso AS FLOAT)) as peso, MAX(CAST(peso_bruto AS FLOAT)) as peso_bruto 
                 FROM t_cadastro_produto_v2 GROUP BY codigo_supra
             ) prod ON prod.codigo_supra = i.codigo
             GROUP BY i.id_pedido
        ) pb ON pb.id_pedido = p.id_pedido
        LEFT JOIN t_cadastro_cliente_v2 c ON c.cadastro_codigo_da_empresa::text = p.codigo_cliente
        WHERE rp.id_retirada = :ret_id
        ORDER BY rp.id ASC
    """)
    
    rows = db.execute(sql, {"ret_id": id}).mappings().all()
    lista_final = [dict(r) for r in rows]
    
    ids_vinculados = {str(r["id_pedido"]) for r in lista_final}
    data_ref = db_ret.data_retirada.date() if db_ret.data_retirada else None
    
    if data_ref:
        sql_sugeridos = text("""
            SELECT 
                NULL AS id_carga_pedido,
                p.id_pedido::text AS numero_pedido,
                NULL AS ordem_carregamento,
                p.id_pedido,
                p.codigo_cliente,
                COALESCE(c.cadastro_nome_cliente, p.cliente) AS cliente_nome,
                c.cadastro_nome_fantasia as nome_fantasia,
                p.status,
                p.fornecedor,
                'RETIRADA' as modalidade,
                CAST(COALESCE(pb.peso_liquido_total, p.peso_total_kg, 0) AS FLOAT) AS peso_total,
                CAST(COALESCE(pb.peso_bruto_total, pb.peso_liquido_total, p.peso_total_kg, 0) AS FLOAT) AS peso_bruto_total,
                c.entrega_municipio AS municipio,
                c.entrega_rota_principal AS rota_principal,
                c.entrega_rota_aproximacao AS rota_aproximacao,
                NULL AS observacoes,
                NULL AS retirada_tipo,
                NULL AS retirada_nome_terceiro,
                NULL AS retirada_veiculo_modelo,
                NULL AS retirada_veiculo_placa,
                NULL AS retirada_horario
            FROM tb_pedidos p
            LEFT JOIN (
                 SELECT 
                     i.id_pedido,
                     SUM(i.quantidade * COALESCE(CAST(prod.peso AS FLOAT), 0)) as peso_liquido_total,
                     SUM(i.quantidade * COALESCE(CAST(prod.peso_bruto AS FLOAT), CAST(prod.peso AS FLOAT), 0)) as peso_bruto_total
                 FROM tb_pedidos_itens i
                 LEFT JOIN (
                     SELECT codigo_supra, MAX(CAST(peso AS FLOAT)) as peso, MAX(CAST(peso_bruto AS FLOAT)) as peso_bruto 
                     FROM t_cadastro_produto_v2 GROUP BY codigo_supra
                 ) prod ON prod.codigo_supra = i.codigo
                 GROUP BY i.id_pedido
            ) pb ON pb.id_pedido = p.id_pedido
            LEFT JOIN t_cadastro_cliente_v2 c ON c.cadastro_codigo_da_empresa::text = p.codigo_cliente
            WHERE (p.usar_valor_com_frete = FALSE OR p.usar_valor_com_frete IS NULL)
              AND p.status NOT IN ('FATURADO', 'CANCELADO')
              AND p.created_at::date = :data_ref
              AND NOT EXISTS (
                  SELECT 1 FROM tb_retiradas_pedidos xrp
                  WHERE xrp.numero_pedido = p.id_pedido::text
              )
        """)
        
        rows_sugeridos = db.execute(sql_sugeridos, {"data_ref": data_ref}).mappings().all()
        for r in rows_sugeridos:
            if str(r["id_pedido"]) not in ids_vinculados:
                lista_final.append(dict(r))
                
    return lista_final


# ------------- PDF EXPORT ENDPOINTS -------------

from fastapi.responses import Response
from services import relatorios_pdf_service

@router.get("/romaneio/{retirada_id}/pdf")
def download_romaneio_retirada_pdf(retirada_id: int, db: Session = Depends(get_db)):
    pdf_content = relatorios_pdf_service.gerar_pdf_romaneio_retirada(db, retirada_id)
    if not pdf_content:
        raise HTTPException(status_code=404, detail="Lote de retirada não encontrado")
    
    return Response(
        content=pdf_content,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=romaneio_retirada_{retirada_id}.pdf"}
    )

@router.get("/resumo-produtos/{retirada_id}/pdf")
def download_resumo_produtos_retirada_pdf(retirada_id: int, db: Session = Depends(get_db)):
    pdf_content = relatorios_pdf_service.gerar_pdf_resumo_produtos_retirada(db, retirada_id)
    if not pdf_content:
        raise HTTPException(status_code=404, detail="Lote de retirada não encontrado")
    
    return Response(
        content=pdf_content,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=resumo_produtos_retirada_{retirada_id}.pdf"}
    )

@router.get("/romaneio-lote/pdf")
def download_romaneio_retirada_lote_pdf(ids: str, db: Session = Depends(get_db)):
    id_list = [int(i.strip()) for i in ids.split(',') if i.strip().isdigit()]
    pdf_content = relatorios_pdf_service.gerar_pdf_romaneio_retirada_lote(db, id_list)
    if not pdf_content:
        raise HTTPException(status_code=404, detail="Nenhuma retirada encontrada")
    
    return Response(
        content=pdf_content,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=romaneio_retiradas_lote.pdf"}
    )

@router.get("/resumo-lote/pdf")
def download_resumo_retirada_lote_pdf(ids: str, db: Session = Depends(get_db)):
    id_list = [int(i.strip()) for i in ids.split(',') if i.strip().isdigit()]
    pdf_content = relatorios_pdf_service.gerar_pdf_resumo_produtos_retirada_lote(db, id_list)
    if not pdf_content:
        raise HTTPException(status_code=404, detail="Nenhuma retirada encontrada")
    
    return Response(
        content=pdf_content,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=resumo_retiradas_lote.pdf"}
    )

@router.post("/{retirada_id}/confirmar")
def confirmar_retirada(retirada_id: int, db: Session = Depends(get_db), current_user: UsuarioModel = Depends(get_current_user)):
    db_ret = db.query(RetiradaModel).filter(RetiradaModel.id == retirada_id).first()
    if not db_ret:
        raise HTTPException(status_code=404, detail="Retirada não encontrada")
    
    retirada_pedidos = db.query(RetiradaPedidoModel).filter(RetiradaPedidoModel.id_retirada == retirada_id).all()
    if not retirada_pedidos:
        raise HTTPException(status_code=400, detail="Esta retirada não possui pedidos vinculados.")

    pedidos_com_erro = []
    pedidos_db = []
    
    for rp in retirada_pedidos:
        num_ped = str(rp.numero_pedido)
        if not num_ped.isdigit():
            continue
        id_pedido = int(num_ped)
        
        # Lock e busca o status do pedido, código da empresa e campos de faturamento
        resultado = db.execute(
            text("""
                SELECT p.status, c.cadastro_codigo_da_empresa, p.id_pedido::text as num_pedido_vis,
                       p.pedido_supra, p.nota_fiscal, p.data_faturamento, p.valor_nota
                FROM public.tb_pedidos p
                LEFT JOIN public.t_cadastro_cliente_v2 c ON c.cadastro_codigo_da_empresa::text = p.codigo_cliente
                WHERE p.id_pedido = :id
            """),
            {"id": id_pedido}
        ).first()
        
        if not resultado:
            continue
            
        de_status, codigo_empresa, num_pedido_vis, ped_supra, nota_fiscal, dt_fat, val_nota = resultado
        
        erros_item = []
        if not codigo_empresa or not str(codigo_empresa).strip():
            erros_item.append("Cliente sem código da empresa")
        if not ped_supra or not str(ped_supra).strip() or str(ped_supra).lower() == 'nan':
            erros_item.append("Sem Pedido Supra")
        if not nota_fiscal or not str(nota_fiscal).strip() or str(nota_fiscal).lower() == 'nan':
            erros_item.append("Sem Nota Fiscal")
        if not dt_fat:
            erros_item.append("Sem Data de Faturamento")
        if val_nota is None:
            erros_item.append("Sem Valor da Nota")
            
        if erros_item:
            pedidos_com_erro.append(f"Pedido {num_pedido_vis} ({', '.join(erros_item)})")
        else:
            pedidos_db.append((id_pedido, de_status))
            
    if pedidos_com_erro:
        raise HTTPException(
            status_code=400,
            detail="Não foi possível confirmar a retirada. A retirada possui pedidos não faturados ou com pendências:<br>" + "<br>".join(pedidos_com_erro)
        )
        
    for id_pedido, de_status in pedidos_db:
        db.execute(text("""
            UPDATE public.tb_pedidos
            SET status = 'FATURADO_SUPRA',
                atualizado_em = (now() AT TIME ZONE 'America/Sao_Paulo'),
                atualizado_por = 'sistema',
                data_faturamento = COALESCE(data_faturamento, (now() AT TIME ZONE 'America/Sao_Paulo'))
            WHERE id_pedido = :id_pedido
        """), {"id_pedido": id_pedido})
        
        try:
            with db.begin_nested():
                db.execute(text("""
                    INSERT INTO public.pedido_status_event (id, pedido_id, de_status, para_status, user_id, motivo, metadata, created_at)
                    VALUES (gen_random_uuid(), :pedido_id, :de_status, 'FATURADO_SUPRA', 'sistema', 'Retirada confirmada', '{}'::jsonb, now())
                """), {
                    "pedido_id": id_pedido,
                    "de_status": de_status
                })
        except Exception:
            pass

    from zoneinfo import ZoneInfo
    tz_sp = ZoneInfo("America/Sao_Paulo")
    now_sp = datetime.now(tz_sp).replace(tzinfo=None)

    db_ret.is_historico = True
    db_ret.data_retirada = now_sp
    
    # Gerar snapshot de auditoria
    gerar_snapshot_retirada(db, retirada_id, db_ret, retirada_pedidos, current_user.email)
    
    db.commit()
    return {"status": "success", "message": "Retirada confirmada com sucesso!"}
