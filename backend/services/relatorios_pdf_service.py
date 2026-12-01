# backend/services/relatorios_pdf_service.py

from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas
from reportlab.lib.units import cm
from reportlab.platypus import Table, TableStyle, Paragraph
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib import colors
from reportlab.lib.utils import ImageReader
from datetime import datetime
from pathlib import Path
import io
from copy import copy
from sqlalchemy import text
from utils.string_utils import clean_client_name

# Palette and standard formatters (based on pdf_service.py)
SUPRA_BAR = colors.Color(0.78, 0.70, 0.60)       # Header bar
SUPRA_TEXT = colors.Color(0.1, 0.1, 0.1)        # Dark text
SUPRA_BG_LIGHT = colors.Color(0.95, 0.95, 0.95) # Alternating rows

def _br_number(value, decimals=2, suffix=""):
    if value is None: value = 0
    try: value = float(value)
    except: value = 0.0
    fmt = f"{{:,.{decimals}f}}"
    s = fmt.format(value)
    s = s.replace(",", "X").replace(".", ",").replace("X", ".")
    return s + suffix

def _get_logo_path():
    base_dir = Path(__file__).resolve().parents[2]
    # Try to find logo in known locations
    candidates = [
        base_dir / "frontend" / "public" / "tabela_preco" / "logo_cliente_supra.png",
        base_dir / "frontend" / "public" / "logo_cliente_supra.png",
        base_dir / "frontend" / "public" / "logo.png"
    ]
    for p in candidates:
        if p.exists(): return p
    return None

def _draw_header(c, width, height, title, subtitle=""):
    margin_x = 0.7 * cm
    margin_y = 0.5 * cm
    available_width = width - 2 * margin_x
    top_y = height - margin_y

    # Logo
    logo_path = _get_logo_path()
    logo_h = 0
    if logo_path:
        try:
            img = ImageReader(str(logo_path))
            logo_w = 3.0 * cm
            iw, ih = img.getSize()
            logo_h = logo_w * ih / iw
            c.drawImage(img, width - margin_x - logo_w, top_y - logo_h, width=logo_w, height=logo_h, preserveAspectRatio=True, mask="auto")
        except: pass

    # Header Bar
    faixa_h = 1.0 * cm
    faixa_y = top_y - logo_h - 0.2 * cm
    c.setFillColor(SUPRA_BAR)
    c.rect(margin_x, faixa_y - faixa_h, available_width, faixa_h, stroke=0, fill=1)

    # Title
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 14)
    c.drawString(margin_x + 0.3 * cm, faixa_y - faixa_h + 0.3 * cm, title.upper())

    # Subtitle / Date
    c.setFont("Helvetica", 9)
    c.drawRightString(width - margin_x, faixa_y - faixa_h + 0.55 * cm, f"Gerado em: {datetime.now().strftime('%d/%m/%Y %H:%M')}")
    if subtitle:
        c.drawRightString(width - margin_x, faixa_y - faixa_h + 0.15 * cm, subtitle)

    return faixa_y - faixa_h - 0.5 * cm

# ----------------------------------------------------------------------------
# REPORT 1 - MANUTENÇÃO DE PEDIDOS / FORMAÇÃO DE CARGAS
# ----------------------------------------------------------------------------

def gerar_pdf_formacao_carga(db, carga_id: int) -> bytes:
    # 1. Fetch Carga info
    sql_carga = text("SELECT * FROM tb_cargas WHERE id = :cid")
    carga = db.execute(sql_carga, {"cid": carga_id}).mappings().first()
    if not carga: return None

    # 2. Fetch Orders linked to this load
    sql_pedidos = text("""SELECT
            cp.ordem_carregamento,
            p.id_pedido,
            p.codigo_cliente,
            COALESCE(c.cadastro_nome_cliente, p.cliente) AS cliente,
            c.cadastro_nome_fantasia as nome_fantasia,
            CASE WHEN p.usar_valor_com_frete THEN 'C/ FRETE' ELSE 'S/ FRETE' END as modalidade,
            c.entrega_municipio as cidade,
            c.entrega_rota_principal as rota_geral,
            c.entrega_rota_aproximacao as rota_aprox,
            p.fornecedor,
            p.peso_total_kg,
            COALESCE(pb.peso_liquido_total, p.peso_total_kg, 0) as peso_liquido_total,
            COALESCE(pb.peso_bruto_total, pb.peso_liquido_total, p.peso_total_kg, 0) as peso_bruto_total,
            p.total_pedido as valor_total
        FROM tb_cargas_pedidos cp
        JOIN tb_pedidos p ON cp.numero_pedido = p.id_pedido::text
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
        LEFT JOIN public.t_cadastro_cliente_v2 c ON c.cadastro_codigo_da_empresa::text = p.codigo_cliente
        WHERE cp.id_carga = :cid
        ORDER BY CASE WHEN cp.ordem_carregamento IS NOT NULL AND cp.ordem_carregamento > 0 THEN 0 ELSE 1 END,
                 cp.ordem_carregamento DESC NULLS LAST,
                 p.id_pedido DESC""")
    pedidos = db.execute(sql_pedidos, {"cid": carga_id}).mappings().all()

    # Mapeamento da ordem: Carregamento (maior -> menor) e Entrega (menor -> maior)
    valid_orders_asc = sorted({
        int(p.ordem_carregamento)
        for p in pedidos
        if p.ordem_carregamento is not None and int(p.ordem_carregamento) > 0
    })
    valid_orders_desc = list(reversed(valid_orders_asc))
    entrega_map = {desc_val: asc_val for desc_val, asc_val in zip(valid_orders_desc, valid_orders_asc)}

    # 3. Draw PDF
    total_liq = sum(p.peso_liquido_total or 0 for p in pedidos)
    total_bruto = sum(p.peso_bruto_total or 0 for p in pedidos)

    buffer = io.BytesIO()
    pagesize = landscape(A4)
    c = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize

    subtitle = f"Carga: {carga.get('numero_carga') or carga.get('id') or ''} - {carga.get('nome_carga') or ''}"
    y = _draw_header(c, width, height, "Manutenção de Pedidos / Formação de Carga", subtitle)

    # Totais no cabeçalho — canto direito, acima da tabela
    c.setFont("Helvetica-Bold", 9)
    c.setFillColor(colors.black)
    c.drawRightString(width - 0.7*cm, y, f"TOTAL P. LÍQ: {_br_number(total_liq, 0)} kg   |   TOTAL P. BRUTO: {_br_number(total_bruto, 0)} kg")
    y -= 0.8*cm

    # Table Data
    # Columns: CARREGAMENTO | ENTREGA | Nº CARGA | Nº PEDIDO | PESO LÍQ. ACUM | CÓDIGO | CLIENTE | N. FANTASIA | MUNICÍPIO | ROTA G. | ROTA A.
    styles = getSampleStyleSheet()
    style_wrapped = copy(styles["Normal"])
    style_wrapped.fontSize = 7
    style_wrapped.leading = 8
    style_wrapped.textColor = colors.black

    # style_header for wrapping
    style_header = copy(styles["Normal"])
    style_header.fontSize = 7.5
    style_header.leading = 8.5
    style_header.fontName = 'Helvetica-Bold'
    style_header.textColor = colors.white
    style_header.alignment = 0 # Left

    style_header_center = copy(style_header)
    style_header_center.alignment = 1 # Center

    style_header_right = copy(style_header)
    style_header_right.alignment = 2 # Right

    header_row = [
        Paragraph("CARREGAMENTO", style_header_center),
        Paragraph("ENTREGA", style_header_center),
        Paragraph("Nº CARGA", style_header),
        Paragraph("Nº PEDIDO", style_header),
        Paragraph("PESO LÍQ.<br/>ACUM", style_header_right),
        Paragraph("CÓDIGO", style_header),
        Paragraph("CLIENTE", style_header),
        Paragraph("N. FANTASIA", style_header),
        Paragraph("MUNICÍPIO", style_header),
        Paragraph("ROTA G.", style_header),
        Paragraph("ROTA A.", style_header),
    ]

    data = [header_row]

    for p in pedidos:
        cliente_p = Paragraph(clean_client_name(p.cliente), style_wrapped)
        fantasia_p = Paragraph(str(p.nome_fantasia or ""), style_wrapped)
        cidade_p = Paragraph(str(p.cidade or ""), style_wrapped)
        ordem_num = int(p.ordem_carregamento) if (p.ordem_carregamento is not None and int(p.ordem_carregamento) > 0) else None
        carreg_disp = str(ordem_num) if ordem_num is not None else "-"
        entrega_disp = str(entrega_map[ordem_num]) if ordem_num is not None else "-"

        data.append([
            carreg_disp,
            entrega_disp,
            str(carga.get('numero_carga') or ""),
            str(p.id_pedido),
            _br_number(p.peso_liquido_total, 0),
            str(p.codigo_cliente or p.id_pedido),
            cliente_p,
            fantasia_p,
            cidade_p,
            str(p.rota_geral or "")[:2],
            str(p.rota_aprox or "")[:2]
        ])

    col_widths = [2.6*cm, 1.7*cm, 1.6*cm, 1.7*cm, 2.3*cm, 1.6*cm, 6.4*cm, 4.1*cm, 3.5*cm, 1.4*cm, 1.4*cm]

    table = Table(data, colWidths=col_widths, repeatRows=1)
    style = TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SUPRA_BAR),
        ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ('ALIGN', (0, 0), (1, -1), 'CENTER'), # Carregamento e Entrega
        ('ALIGN', (4, 0), (4, -1), 'RIGHT'),  # Peso Líq. Acum
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('FONTSIZE', (0, 0), (-1, -1), 8),
        ('LEFTPADDING', (0, 0), (-1, -1), 3),
        ('RIGHTPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 4),
        ('TOPPADDING', (0, 0), (-1, 0), 4),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
    ])
    for i in range(1, len(data)):
        if i % 2 == 0: style.add('BACKGROUND', (0, i), (-1, i), SUPRA_BG_LIGHT)
    
    table.setStyle(style)
    tw, th = table.wrap(width - 1.4*cm, height)
    table.drawOn(c, 0.7*cm, y - th)

    c.showPage()
    c.save()
    buffer.seek(0)
    return buffer.read()

# ----------------------------------------------------------------------------
# REPORT 2 - ROMANEIO
# ----------------------------------------------------------------------------

def gerar_pdf_romaneio(db, carga_id: int) -> bytes:
    sql_carga = text("""
        SELECT c.*, t.motorista, t.modelo, t.veiculo_placa, t.transportadora 
        FROM tb_cargas c 
        LEFT JOIN tb_transporte t ON c.id_transporte = t.id
        WHERE c.id = :cid
    """)
    carga = db.execute(sql_carga, {"cid": carga_id}).mappings().first()
    if not carga: return None

    sql_pedidos = text("""SELECT 
            cp.ordem_carregamento,
            p.id_pedido,
            p.codigo_cliente,
            p.pedido_supra,
            COALESCE(c.cadastro_nome_cliente, p.cliente) AS cliente,
            c.cadastro_nome_fantasia as nome_fantasia,
            c.entrega_municipio as cidade,
            p.peso_total_kg,
            p.status,
            COALESCE(pw.peso_liquido_total, p.peso_total_kg, 0) as peso_liquido_total,
            COALESCE(pw.peso_bruto_total, pw.peso_liquido_total, p.peso_total_kg, 0) as peso_bruto_total,
            c.entrega_observacao_motorista as obs_carga,
            cp.retirada_tipo,
            cp.retirada_nome_terceiro,
            cp.retirada_veiculo_modelo,
            cp.retirada_veiculo_placa,
            cp.retirada_horario
        FROM tb_cargas_pedidos cp
        JOIN tb_pedidos p ON cp.numero_pedido = p.id_pedido::text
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
        ) pw ON pw.id_pedido = p.id_pedido
        LEFT JOIN public.t_cadastro_cliente_v2 c ON c.cadastro_codigo_da_empresa::text = p.codigo_cliente
        WHERE cp.id_carga = :cid
        ORDER BY CASE WHEN cp.ordem_carregamento IS NOT NULL AND cp.ordem_carregamento > 0 THEN 0 ELSE 1 END,
                 cp.ordem_carregamento DESC NULLS LAST,
                 p.id_pedido DESC
    """)
    pedidos = db.execute(sql_pedidos, {"cid": carga_id}).mappings().all()

    # Mapeamento da ordem: Carregamento (maior -> menor) e Entrega (menor -> maior)
    valid_orders_asc = sorted({
        int(p.ordem_carregamento)
        for p in pedidos
        if p.ordem_carregamento is not None and int(p.ordem_carregamento) > 0
    })
    valid_orders_desc = list(reversed(valid_orders_asc))
    entrega_map = {desc_val: asc_val for desc_val, asc_val in zip(valid_orders_desc, valid_orders_asc)}

    buffer = io.BytesIO()
    pagesize = landscape(A4)
    c = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize

    # Header Info from drawing
    is_ret = bool(carga.get('is_retirada'))
    titulo_pdf = "Romaneio de Retirada" if is_ret else "Romaneio de Entrega"
    y = _draw_header(c, width, height, titulo_pdf)

    # Header Block
    c.setFillColor(colors.black)
    c.setFont("Helvetica-Bold", 12)
    
    data_carregamento = carga.get('data_carregamento')
    data_str = data_carregamento.strftime('%d/%m/%Y') if data_carregamento else '____/____/____'
    
    # Totais: calculados aqui
    total_liq_val = sum(getattr(p, 'peso_liquido_total', 0.0) or getattr(p, 'peso_total_kg', 0.0) or 0.0 for p in pedidos)
    total_bruto_val = sum(getattr(p, 'peso_bruto_total', 0.0) or getattr(p, 'peso_total_kg', 0.0) or 0.0 for p in pedidos)

    filiais = []
    for p in pedidos:
        f = (p.get('fornecedor') if hasattr(p, 'get') else None) or getattr(p, 'fornecedor', None)
        if f and str(f).strip() and str(f).strip() not in filiais:
            filiais.append(str(f).strip())
    filial_str = " / ".join(filiais) if filiais else "DISPET DISTRIBUIDORA"

    if is_ret:
        # Tudo em uma única linha no topo para economizar espaço
        filial_text = f"FILIAL: {filial_str}"
        c.drawString(0.7*cm, y, filial_text)
        filial_w = c.stringWidth(filial_text, "Helvetica-Bold", 12)
        pos_ret = max(7.0*cm, 0.7*cm + filial_w + 0.6*cm)
        c.drawString(pos_ret, y, f"RETIRADA Nº: {carga.get('numero_carga') or ''}")
        c.drawString(pos_ret + 5.5*cm, y, f"DATA RETIRADA: {data_str}")
        c.drawRightString(width - 0.7*cm, y, f"P. LÍQ: {_br_number(total_liq_val, 0)} kg   |   P. BRUTO: {_br_number(total_bruto_val, 0)} kg")
        y -= 0.65*cm
    else:
        filial_text = f"FILIAL: {filial_str}"
        c.drawString(0.7*cm, y, filial_text)
        filial_w = c.stringWidth(filial_text, "Helvetica-Bold", 12)
        pos_carga = max(11.0*cm, 0.7*cm + filial_w + 0.8*cm)
        c.drawString(pos_carga, y, f"CARGA Nº: {carga.get('numero_carga') or carga.get('id') or ''}")
        c.drawRightString(width - 0.7*cm, y, f"DATA CARREGAMENTO: {data_str}")
        y -= 0.55*cm

        c.drawString(0.7*cm, y, f"TRANSPORTADORA: {carga.get('transportadora') or 'Próprio'}")
        c.drawRightString(width - 0.7*cm, y, f"TOTAL P. LÍQ: {_br_number(total_liq_val, 0)} kg   |   TOTAL P. BRUTO: {_br_number(total_bruto_val, 0)} kg")
        y -= 0.6*cm

        c.drawString(0.7*cm, y, f"MOTORISTA: {carga.get('motorista') or '-'}")
        c.drawRightString(width - 0.7*cm, y, f"VEÍCULO: {carga.get('modelo') or '-'} / PLACA: {carga.get('veiculo_placa') or '-'}")
        y -= 0.75*cm
    
    y -= 0.65*cm

    # Table columns: CÓDIGO | CLIENTE | N. FANTASIA | MUNICÍPIO | ORDEM | PESO LÍQ. ACUM | OBSERVAÇÕES
    styles = getSampleStyleSheet()
    style_wrapped = copy(styles["Normal"])
    style_wrapped.fontSize = 8
    style_wrapped.leading = 9
    style_wrapped.textColor = colors.black

    style_header_col = copy(styles["Normal"])
    style_header_col.fontSize = 10
    style_header_col.leading = 11
    style_header_col.textColor = colors.white
    style_header_col.fontName = 'Helvetica-Bold'
    style_header_col.alignment = 2  # Right

    style_header_left = copy(styles["Normal"])
    style_header_left.fontSize = 10
    style_header_left.leading = 11
    style_header_left.textColor = colors.white
    style_header_left.fontName = 'Helvetica-Bold'
    style_header_left.alignment = 0  # Left

    if is_ret:
        # Colunas do romaneio de retirada agrupadas
        data_hora_hdr = Paragraph("DATA / HORA", style_header_left)
        status_hdr = Paragraph("STATUS", style_header_left)
        pedido_hdr = Paragraph("PEDIDO (SIS/SUPRA)", style_header_left)
        cliente_hdr = Paragraph("CLIENTE", style_header_left)
        municipio_hdr = Paragraph("MUNICÍPIO", style_header_left)
        peso_liq_hdr = Paragraph("PESO LÍQ.", style_header_col)
        veiculo_hdr = Paragraph("VEÍCULO / PLACA", style_header_left)
        obs_hdr = Paragraph("OBSERVAÇÃO", style_header_left)

        data = [[data_hora_hdr, status_hdr, pedido_hdr, cliente_hdr, municipio_hdr, peso_liq_hdr, veiculo_hdr, obs_hdr]]

        # Data do lote formatada
        data_ret_str = data_carregamento.strftime('%d/%m/%Y') if data_carregamento else '---'

        for p in pedidos:
            # 1. Data/Hora
            horario = str(p.retirada_horario or "").strip()
            data_hora_txt = f"{data_ret_str} {horario}" if horario else f"{data_ret_str}"
            data_hora_p = Paragraph(data_hora_txt, style_wrapped)

            # 2. Status
            status_p = Paragraph(str(p.status or "").strip() or "Pendente", style_wrapped)

            # 3. Pedido (SIS/SUPRA)
            supra_text = str(p.pedido_supra or "").strip()
            pedido_txt = f"{p.id_pedido} / {supra_text}" if supra_text and supra_text != "---" else f"{p.id_pedido}"
            pedido_p = Paragraph(pedido_txt, style_wrapped)

            # 4. Cliente
            cod = str(p.codigo_cliente or "").strip()
            if not cod or "nao cadastrado" in cod.lower() or "não cadastrado" in cod.lower():
                cod = "Não Cadastrado"
            nome_cli = clean_client_name(p.cliente)
            fantasia = str(p.nome_fantasia or "").strip()
            cliente_txt = f"{cod} - {nome_cli}"
            if fantasia:
                cliente_txt += f" ({fantasia})"
            cliente_p = Paragraph(cliente_txt, style_wrapped)

            # 5. Município
            cidade_p = Paragraph(str(p.cidade or ""), style_wrapped)

            # 6. Peso Líquido
            peso_liq_val = getattr(p, 'peso_liquido_total', None)
            if peso_liq_val is None:
                peso_liq_val = getattr(p, 'peso_total_kg', 0.0) or 0.0
            peso_liq_txt = Paragraph(_br_number(peso_liq_val, 0), style_wrapped)

            # 7. Veículo / Placa
            ret_resp = "Terceiro" if (p.retirada_tipo or "").upper() == "TERCEIRO" else "Cliente"
            if ret_resp == "Terceiro" and p.retirada_nome_terceiro:
                ret_resp = f"Terceiro: {p.retirada_nome_terceiro}"
            
            ret_veic = ""
            if p.retirada_veiculo_placa:
                ret_veic = f"{p.retirada_veiculo_modelo or ''} ({p.retirada_veiculo_placa})"
            elif p.retirada_veiculo_modelo:
                ret_veic = f"{p.retirada_veiculo_modelo}"
            else:
                ret_veic = "-"
            veic_txt = f"{ret_resp} | {ret_veic}"
            veiculo_p = Paragraph(veic_txt, style_wrapped)

            # 8. Observação
            obs_p = Paragraph(str(p.obs_carga or "").strip() or "---", style_wrapped)

            data.append([
                data_hora_p,
                status_p,
                pedido_p,
                cliente_p,
                cidade_p,
                peso_liq_txt,
                veiculo_p,
                obs_p
            ])

        table = Table(data, colWidths=[2.8*cm, 2.0*cm, 2.5*cm, 7.5*cm, 2.5*cm, 1.8*cm, 4.2*cm, 5.0*cm], repeatRows=1)
        style = TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), SUPRA_BAR),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
            ('ALIGN', (5, 0), (5, -1), 'RIGHT'),  # Peso Líq (coluna index 5)
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
        ])
    else:
        # Colunas do romaneio de entrega com Carregamento (maior -> menor) e Entrega (menor -> maior) no lugar de Ordem
        style_header_center = copy(style_header_left)
        style_header_center.alignment = 1  # Center

        codigo_hdr = Paragraph("CÓDIGO", style_header_left)
        supra_hdr = Paragraph("PEDIDO<br/>SUPRA", style_header_left)
        cliente_hdr = Paragraph("CLIENTE", style_header_left)
        fantasia_hdr = Paragraph("N. FANTASIA", style_header_left)
        municipio_hdr = Paragraph("MUNICÍPIO", style_header_left)
        carreg_hdr = Paragraph("CARREGAMENTO", style_header_center)
        entrega_hdr = Paragraph("ENTREGA", style_header_center)
        peso_liq_hdr = Paragraph("PESO LÍQ.<br/>ACUM", style_header_col)
        obs_hdr = Paragraph("OBSERVAÇÕES", style_header_left)

        data = [[codigo_hdr, supra_hdr, cliente_hdr, fantasia_hdr, municipio_hdr, carreg_hdr, entrega_hdr, peso_liq_hdr, obs_hdr]]

        for p in pedidos:
            cod = str(p.codigo_cliente or "").strip()
            if not cod or "nao cadastrado" in cod.lower() or "não cadastrado" in cod.lower():
                cod = "Não Cadastrado"
                
            supra_text = str(p.pedido_supra or "").strip()
            if not supra_text:
                supra_text = "---"
                
            codigo_p = Paragraph(cod, style_wrapped)
            supra_p = Paragraph(supra_text, style_wrapped)
            cliente_p = Paragraph(clean_client_name(p.cliente), style_wrapped)
            fantasia_p = Paragraph(str(p.nome_fantasia or ""), style_wrapped)
            cidade_p = Paragraph(str(p.cidade or ""), style_wrapped)
            obs_text = str(p.obs_carga or "").strip()

            obs_p = Paragraph(obs_text or "---", style_wrapped)

            peso_liq_val = getattr(p, 'peso_liquido_total', None)
            if peso_liq_val is None:
                peso_liq_val = getattr(p, 'peso_total_kg', 0.0) or 0.0

            ordem_num = int(p.ordem_carregamento) if (p.ordem_carregamento is not None and int(p.ordem_carregamento) > 0) else None
            carreg_disp = str(ordem_num) if ordem_num is not None else "-"
            entrega_disp = str(entrega_map[ordem_num]) if ordem_num is not None else "-"

            data.append([
                codigo_p,
                supra_p,
                cliente_p,
                fantasia_p,
                cidade_p,
                carreg_disp,
                entrega_disp,
                _br_number(peso_liq_val, 0),
                obs_p
            ])

        table = Table(data, colWidths=[2.2*cm, 2.0*cm, 5.5*cm, 3.5*cm, 2.4*cm, 3.3*cm, 2.0*cm, 2.1*cm, 5.3*cm], repeatRows=1)
        style = TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), SUPRA_BAR),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
            ('ALIGN', (5, 0), (6, -1), 'CENTER'), # Carregamento e Entrega
            ('ALIGN', (7, 0), (7, -1), 'RIGHT'),  # Peso Líq (coluna index 7)
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('LEFTPADDING', (0, 0), (-1, -1), 3),
            ('RIGHTPADDING', (0, 0), (-1, -1), 3),
            ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
        ])
    for i in range(1, len(data)):
        if i % 2 == 0: style.add('BACKGROUND', (0, i), (-1, i), SUPRA_BG_LIGHT)
    
    table.setStyle(style)
    tw, th = table.wrap(width - 1.4*cm, height)
    table.drawOn(c, 0.7*cm, y - th)

    c.showPage()
    c.save()
    buffer.seek(0)
    return buffer.read()

# ----------------------------------------------------------------------------
# REPORT 3 - RESUMO DE PRODUTOS
# ----------------------------------------------------------------------------

def gerar_pdf_resumo_produtos(db, carga_id: int) -> bytes:
    sql_resumo = text("""SELECT 
            i.codigo as item_codigo,
            MAX(i.nome) as item_nome,
            SUM(i.quantidade) as qtd_total,
            MAX(i.embalagem) as item_embalagem,
            MAX(COALESCE(prod.estoque_disponivel, 0)) AS estoque_disponivel,
            MAX(COALESCE(prod.estoque_futuro, 0)) AS estoque_futuro,
            MAX(CAST(prod.peso AS FLOAT)) AS peso_unitario,
            MAX(CAST(COALESCE(prod.peso_bruto, prod.peso, 0) AS FLOAT)) AS peso_bruto_unitario,
            CAST(SUM(i.quantidade * COALESCE(prod.peso, 0)) AS FLOAT) AS peso_liquido_total,
            CAST(SUM(i.quantidade * COALESCE(prod.peso_bruto, prod.peso, 0)) AS FLOAT) AS peso_bruto_total,
            MAX(COALESCE(NULLIF(prod.fornecedor, ''), NULLIF(p.fornecedor, ''))) AS filial
        FROM tb_cargas_pedidos cp
        JOIN tb_pedidos p ON cp.numero_pedido = p.id_pedido::text
        JOIN tb_pedidos_itens i ON i.id_pedido = p.id_pedido
        LEFT JOIN (
            SELECT codigo_supra, 
                   MAX(CAST(peso AS FLOAT)) as peso, 
                   MAX(CAST(peso_bruto AS FLOAT)) as peso_bruto, 
                   MAX(estoque_disponivel) as estoque_disponivel, 
                   MAX(estoque_futuro) as estoque_futuro,
                   MAX(fornecedor) as fornecedor
            FROM t_cadastro_produto_v2
            GROUP BY codigo_supra
        ) prod ON prod.codigo_supra = i.codigo
        WHERE cp.id_carga = :cid
        GROUP BY i.codigo, i.nome
        HAVING SUM(i.quantidade) > 0
        ORDER BY peso_liquido_total DESC""")
    produtos = db.execute(sql_resumo, {"cid": carga_id}).mappings().all()
    carga = db.execute(text("SELECT * FROM tb_cargas WHERE id = :cid"), {"cid": carga_id}).mappings().first()

    buffer = io.BytesIO()
    pagesize = A4
    c = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize

    # Internal draw logic to reuse in Completo
    _desenhar_resumo_logic(c, db, carga, produtos, width, height)

    c.showPage()
    c.save()
    buffer.seek(0)
    return buffer.read()

def _desenhar_resumo_logic(c, db, carga, produtos, width, height, y_start=None):
    # Calcular totais antecipadamente para o cabeçalho
    total_liq = sum(getattr(p, 'peso_liquido_total', 0.0) or 0.0 for p in produtos)
    total_bruto = sum(getattr(p, 'peso_bruto_total', 0.0) or 0.0 for p in produtos)

    # Identificar filiais distintas dinamicamente a partir dos produtos
    filiais = []
    for p in produtos:
        f = (p.get('filial') if hasattr(p, 'get') else None) or getattr(p, 'filial', None)
        if f and str(f).strip() and str(f).strip() not in filiais:
            filiais.append(str(f).strip())
    filial_str = " / ".join(filiais) if filiais else "DISPET DISTRIBUIDORA"

    if y_start is None:
        y = _draw_header(c, width, height, "RESUMO DE PRODUTOS")
        # Header Info as per drawing 4: Filial | CARGA Nº | DATA
        c.setFont("Helvetica-Bold", 10)
        c.setFillColor(colors.black)
        c.drawString(0.7*cm, y, f"Filial: {filial_str}")
        c.drawString(7.0*cm, y, f"CARGA Nº: {carga.get('numero_carga') or carga.get('id') or ''}")
        
        data_carregamento = carga.get('data_carregamento')
        data_str = data_carregamento.strftime('%d/%m/%Y') if data_carregamento else '____/____/____'
        c.drawRightString(width - 0.7*cm, y, f"DATA CARREGAMENTO: {data_str}")
        y -= 0.5*cm

        # Totais no cabeçalho — iniciar a informação alinhando com a palavra carga (X = 7.0*cm)
        c.setFont("Helvetica-Bold", 9)
        c.drawString(7.0*cm, y, f"TOTAL P. LÍQ: {_br_number(total_liq, 0)} kg   |   TOTAL P. BRUTO: {_br_number(total_bruto, 0)} kg")
        y -= 0.8*cm
    else:
        y = y_start

    # Table columns: CÓDIGO | DESCRIÇÃO | Peso EMB. | Emb. | OBS. | QTD | P. LÍQ
    data = [["CÓDIGO", "DESCRIÇÃO", "Peso\nEMB.", "Emb.", "OBS.", "QTD", "P. LÍQ"]]
    
    for p in produtos:
        peso_unit = getattr(p, 'peso_unitario', 0.0) or 0.0
        peso_total = getattr(p, 'peso_liquido_total', 0.0) or 0.0
        estq_disp = getattr(p, 'estoque_disponivel', 0.0) or 0.0
        estq_ft = getattr(p, 'estoque_futuro', 0.0) or 0.0
        data.append([
            str(p.item_codigo),
            str(p.item_nome)[:50],
            _br_number(peso_unit, 0),
            str(p.item_embalagem or ""),
            "",
            str(int(p.qtd_total or 0)),
            _br_number(peso_total, 0),
        ])

    # Width distribution for portrait A4 (~19.6cm total)
    col_widths = [1.8*cm, 7.5*cm, 1.8*cm, 1.5*cm, 3.8*cm, 1.5*cm, 1.7*cm]
    table = Table(data, colWidths=col_widths, repeatRows=1)
    style = TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SUPRA_BAR),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ('ALIGN', (2, 0), (2, -1), 'CENTER'), # Peso EMB.
        ('ALIGN', (5, 0), (6, -1), 'CENTER'), # Qtd, P. LÍQ
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 8),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
    ])
    for i in range(1, len(data)):
        if i % 2 == 0: style.add('BACKGROUND', (0, i), (-1, i), SUPRA_BG_LIGHT)
    
    table.setStyle(style)
    tw, th = table.wrap(width - 1.4*cm, height)
    table.drawOn(c, 0.7*cm, y - th)
    return y - th

# ----------------------------------------------------------------------------
# REPORT 4 - RELATÓRIO COMPLETO (MERGED)
# ----------------------------------------------------------------------------

def gerar_pdf_relatorio_completo(db, carga_id: int) -> bytes:
    # Fetch all info for both parts
    sql_carga = text("""
        SELECT c.*, t.motorista, t.modelo, t.veiculo_placa, t.transportadora 
        FROM tb_cargas c 
        LEFT JOIN tb_transporte t ON c.id_transporte = t.id
        WHERE c.id = :cid
    """)
    carga = db.execute(sql_carga, {"cid": carga_id}).mappings().first()
    if not carga: return None

    sql_pedidos = text("""
        SELECT 
            cp.ordem_carregamento,
            p.id_pedido,
            p.codigo_cliente,
            p.pedido_supra,
            COALESCE(c.cadastro_nome_cliente, p.cliente) AS cliente,
            c.cadastro_nome_fantasia as nome_fantasia,
            c.entrega_municipio as cidade,
            p.peso_total_kg,
            COALESCE(pw.peso_liquido_total, p.peso_total_kg, 0) as peso_liquido_total,
            COALESCE(pw.peso_bruto_total, pw.peso_liquido_total, p.peso_total_kg, 0) as peso_bruto_total,
            c.entrega_observacao_motorista as obs_carga
        FROM tb_cargas_pedidos cp
        JOIN tb_pedidos p ON cp.numero_pedido = p.id_pedido::text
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
        ) pw ON pw.id_pedido = p.id_pedido
        LEFT JOIN public.t_cadastro_cliente_v2 c ON c.cadastro_codigo_da_empresa::text = p.codigo_cliente
        WHERE cp.id_carga = :cid
        ORDER BY CASE WHEN cp.ordem_carregamento IS NOT NULL AND cp.ordem_carregamento > 0 THEN 0 ELSE 1 END,
                 cp.ordem_carregamento DESC NULLS LAST,
                 p.id_pedido DESC
    """)
    pedidos = db.execute(sql_pedidos, {"cid": carga_id}).mappings().all()

    sql_resumo = text("""
        SELECT 
            i.codigo as item_codigo,
            i.nome as item_nome,
            SUM(i.quantidade) as qtd_total,
            MAX(i.embalagem) as item_embalagem,
            MAX(CAST(prod.peso AS FLOAT)) AS peso_unitario,
            MAX(CAST(COALESCE(prod.peso_bruto, prod.peso, 0) AS FLOAT)) AS peso_bruto_unitario,
            CAST(SUM(i.quantidade * COALESCE(prod.peso, 0)) AS FLOAT) AS peso_liquido_total,
            CAST(SUM(i.quantidade * COALESCE(prod.peso_bruto, prod.peso, 0)) AS FLOAT) AS peso_bruto_total,
            MAX(COALESCE(NULLIF(prod.fornecedor, ''), NULLIF(p.fornecedor, ''))) AS filial
        FROM tb_cargas_pedidos cp
        JOIN tb_pedidos p ON cp.numero_pedido = p.id_pedido::text
        JOIN tb_pedidos_itens i ON p.id_pedido = i.id_pedido
        LEFT JOIN (
            SELECT codigo_supra, 
                   MAX(CAST(peso AS FLOAT)) as peso, 
                   MAX(CAST(peso_bruto AS FLOAT)) as peso_bruto,
                   MAX(fornecedor) as fornecedor
            FROM t_cadastro_produto_v2
            GROUP BY codigo_supra
        ) prod ON prod.codigo_supra = i.codigo
        WHERE cp.id_carga = :cid
        GROUP BY i.codigo, i.nome
        HAVING SUM(i.quantidade) > 0
        ORDER BY peso_liquido_total DESC
    """)
    produtos = db.execute(sql_resumo, {"cid": carga_id}).mappings().all()

    buffer = io.BytesIO()
    pagesize = landscape(A4)
    c = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize

    # Part 1: Romaneio
    y = _desenhar_romaneio_logic(c, carga, pedidos, width, height)

    # Add space and Part 2: Resumo
    y -= 1.0 * cm
    # If not enough room, new page
    if y < 4 * cm:
        c.showPage()
        y = None # None triggers draw_header

    c.setFont("Helvetica-Bold", 11)
    if y is None: y = _draw_header(c, width, height, "Relatório Completo - Resumo de Produtos")
    else: c.drawString(0.7*cm, y + 0.2*cm, "RESUMO DE PRODUTOS")

    _desenhar_resumo_logic(c, db, carga, produtos, width, height, y_start=y)

    c.showPage()
    c.save()
    buffer.seek(0)
    return buffer.read()

def _desenhar_romaneio_logic(c, carga, pedidos, width, height):
    y = _draw_header(c, width, height, "Romaneio de Entrega")

    filiais = []
    for p in pedidos:
        f = (p.get('fornecedor') if hasattr(p, 'get') else None) or getattr(p, 'fornecedor', None)
        if f and str(f).strip() and str(f).strip() not in filiais:
            filiais.append(str(f).strip())
    filial_str = " / ".join(filiais) if filiais else "DISPET DISTRIBUIDORA"

    # Header Info: Filial, CARGA Nº, DATA
    c.setFillColor(colors.black)
    c.setFont("Helvetica-Bold", 12)
    filial_text = f"FILIAL: {filial_str}"
    c.drawString(0.7*cm, y, filial_text)
    filial_w = c.stringWidth(filial_text, "Helvetica-Bold", 12)
    pos_carga = max(11.0*cm, 0.7*cm + filial_w + 0.8*cm)
    c.drawString(pos_carga, y, f"CARGA Nº: {carga.get('numero_carga') or carga.get('id') or ''}")
    # Fix missing DATA CARREGAMENTO var definition issue
    data_carregamento = carga.get('data_carregamento')
    data_str = data_carregamento.strftime('%d/%m/%Y') if data_carregamento else '____/____/____'
    c.drawRightString(width - 0.7*cm, y, f"DATA CARREGAMENTO: {data_str}")
    y -= 0.55*cm

    # Calcular totais para o cabeçalho — canto direito
    t_liq = sum(getattr(p, 'peso_liquido_total', 0.0) or getattr(p, 'peso_total_kg', 0.0) or 0.0 for p in pedidos)
    t_bru = sum(getattr(p, 'peso_bruto_total', 0.0) or getattr(p, 'peso_total_kg', 0.0) or 0.0 for p in pedidos)

    # Bloco de transporte em duas linhas para evitar sobreposições horizontais
    c.setFont("Helvetica-Bold", 12)
    c.drawString(0.7*cm, y, f"TRANSPORTADORA: {carga.get('transportadora') or 'Próprio'}")
    c.drawRightString(width - 0.7*cm, y, f"TOTAL P. LÍQ: {_br_number(t_liq, 0)} kg   |   TOTAL P. BRUTO: {_br_number(t_bru, 0)} kg")
    y -= 0.6*cm

    c.drawString(0.7*cm, y, f"MOTORISTA: {carga.get('motorista') or '-'}")
    c.drawRightString(width - 0.7*cm, y, f"VEÍCULO/PLACA: {carga.get('modelo') or '-'} / {carga.get('veiculo_placa') or '-'}")
    y -= 0.85*cm

    styles = getSampleStyleSheet()
    style_wrapped = copy(styles["Normal"])
    style_wrapped.fontSize = 8
    style_wrapped.leading = 9
    style_wrapped.textColor = colors.black

    # Mapeamento da ordem: Carregamento (maior -> menor) e Entrega (menor -> maior)
    valid_orders_asc = sorted({
        int(p.ordem_carregamento)
        for p in pedidos
        if p.ordem_carregamento is not None and int(p.ordem_carregamento) > 0
    })
    valid_orders_desc = list(reversed(valid_orders_asc))
    entrega_map = {desc_val: asc_val for desc_val, asc_val in zip(valid_orders_desc, valid_orders_asc)}

    data = [["CÓDIGO", "PEDIDO\nSUPRA", "CLIENTE", "N. FANTASIA", "MUNICÍPIO", "CARREGAMENTO", "ENTREGA", "PESO LÍQ.\nACUM", "OBSERVAÇÃO PEDIDO"]]
    for p in pedidos:
        # Normalização do Código do cliente
        cod = str(p.codigo_cliente or "").strip()
        if not cod or "nao cadastrado" in cod.lower() or "não cadastrado" in cod.lower():
            cod = "Não Cadastrado"
            
        supra_text = str(p.pedido_supra or "").strip()
        if not supra_text:
            supra_text = "---"
            
        codigo_p = Paragraph(cod, style_wrapped)
        supra_p = Paragraph(supra_text, style_wrapped)
        cliente_p = Paragraph(clean_client_name(p.cliente), style_wrapped)
        fantasia_p = Paragraph(str(p.nome_fantasia or ""), style_wrapped)
        obs_p = Paragraph(str(p.obs_carga or ""), style_wrapped)

        peso_liq_val = getattr(p, 'peso_liquido_total', None)
        if peso_liq_val is None:
            peso_liq_val = getattr(p, 'peso_total_kg', 0.0) or 0.0

        ordem_num = int(p.ordem_carregamento) if (p.ordem_carregamento is not None and int(p.ordem_carregamento) > 0) else None
        carreg_disp = str(ordem_num) if ordem_num is not None else "-"
        entrega_disp = str(entrega_map[ordem_num]) if ordem_num is not None else "-"

        data.append([
            codigo_p,
            supra_p,
            cliente_p,
            fantasia_p,
            str(p.cidade or "")[:20],
            carreg_disp,
            entrega_disp,
            _br_number(peso_liq_val, 0),
            obs_p
        ])

    # 9 colunas com soma totalizando 28.3*cm (largura máxima da área imprimível do A4 paisagem)
    table = Table(data, colWidths=[2.2*cm, 2.0*cm, 5.5*cm, 3.5*cm, 2.4*cm, 3.3*cm, 2.0*cm, 2.1*cm, 5.3*cm], repeatRows=1)
    style = TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SUPRA_BAR),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ('ALIGN', (5, 0), (6, -1), 'CENTER'), # Carregamento e Entrega
        ('ALIGN', (7, 0), (7, -1), 'RIGHT'),  # Peso Líq. (coluna index 7)
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('LEFTPADDING', (0, 0), (-1, -1), 3),
        ('RIGHTPADDING', (0, 0), (-1, -1), 3),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 8),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
    ])
    for i in range(1, len(data)):
        if i % 2 == 0: style.add('BACKGROUND', (0, i), (-1, i), SUPRA_BG_LIGHT)
    
    table.setStyle(style)
    tw, th = table.wrap(width - 1.4*cm, height)
    table.drawOn(c, 0.7*cm, y - th)
    return y - th


def gerar_pdf_romaneio_retirada(db, retirada_id: int) -> bytes:
    sql_retirada = text("""
        SELECT * FROM tb_retiradas WHERE id = :rid
    """)
    retirada = db.execute(sql_retirada, {"rid": retirada_id}).mappings().first()
    if not retirada: return None

    sql_pedidos = text("""SELECT 
            p.id_pedido,
            p.codigo_cliente,
            p.pedido_supra,
            COALESCE(c.cadastro_nome_cliente, p.cliente) AS cliente,
            c.cadastro_nome_fantasia as nome_fantasia,
            c.entrega_municipio as cidade,
            p.peso_total_kg,
            p.status,
            COALESCE(pw.peso_liquido_total, p.peso_total_kg, 0) as peso_liquido_total,
            COALESCE(pw.peso_bruto_total, pw.peso_liquido_total, p.peso_total_kg, 0) as peso_bruto_total,
            c.entrega_observacao_motorista as obs_carga,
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
        ) pw ON pw.id_pedido = p.id_pedido
        LEFT JOIN public.t_cadastro_cliente_v2 c ON c.cadastro_codigo_da_empresa::text = p.codigo_cliente
        WHERE rp.id_retirada = :rid
        ORDER BY rp.id
    """)
    pedidos = db.execute(sql_pedidos, {"rid": retirada_id}).mappings().all()

    buffer = io.BytesIO()
    pagesize = landscape(A4)
    c = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize

    titulo_pdf = "ROMANEIO DE RETIRADA"
    y = _draw_header(c, width, height, titulo_pdf)

    c.setFillColor(colors.black)
    c.setFont("Helvetica-Bold", 10)
    
    data_retirada = retirada.get('data_retirada')
    data_str = data_retirada.strftime('%d/%m/%Y') if data_retirada else '____/____/____'
    
    total_liq_val = sum(getattr(p, 'peso_liquido_total', 0.0) or getattr(p, 'peso_total_kg', 0.0) or 0.0 for p in pedidos)
    total_bruto_val = sum(getattr(p, 'peso_bruto_total', 0.0) or getattr(p, 'peso_total_kg', 0.0) or 0.0 for p in pedidos)

    filiais = []
    for p in pedidos:
        f = (p.get('fornecedor') if hasattr(p, 'get') else None) or getattr(p, 'fornecedor', None)
        if f and str(f).strip() and str(f).strip() not in filiais:
            filiais.append(str(f).strip())
    filial_str = " / ".join(filiais) if filiais else "DISPET DISTRIBUIDORA"

    c.drawString(0.7*cm, y, f"Filial: {filial_str}")
    c.drawString(6.0*cm, y, f"RETIRADA Nº: {retirada.get('numero_retirada') or ''}")
    c.drawString(11.5*cm, y, f"DATA RETIRADA: {data_str}")
    c.drawRightString(width - 0.7*cm, y, f"P. LÍQ: {_br_number(total_liq_val, 0)} kg   |   P. BRUTO: {_br_number(total_bruto_val, 0)} kg")
    y -= 0.6*cm
    y -= 0.7*cm

    styles = getSampleStyleSheet()
    style_wrapped = copy(styles["Normal"])
    style_wrapped.fontSize = 8
    style_wrapped.leading = 9
    style_wrapped.textColor = colors.black

    style_header_col = copy(styles["Normal"])
    style_header_col.fontSize = 8
    style_header_col.leading = 9
    style_header_col.textColor = colors.white
    style_header_col.fontName = 'Helvetica-Bold'
    style_header_col.alignment = 2  # Right

    style_header_left = copy(styles["Normal"])
    style_header_left.fontSize = 8
    style_header_left.leading = 9
    style_header_left.textColor = colors.white
    style_header_left.fontName = 'Helvetica-Bold'
    style_header_left.alignment = 0  # Left

    data_hora_hdr = Paragraph("DATA / HORA", style_header_left)
    status_hdr = Paragraph("STATUS", style_header_left)
    pedido_hdr = Paragraph("PEDIDO (SIS/SUPRA)", style_header_left)
    cliente_hdr = Paragraph("CLIENTE", style_header_left)
    municipio_hdr = Paragraph("MUNICÍPIO", style_header_left)
    peso_liq_hdr = Paragraph("PESO LÍQ.", style_header_col)
    veiculo_hdr = Paragraph("VEÍCULO / PLACA", style_header_left)
    obs_hdr = Paragraph("OBSERVAÇÃO", style_header_left)

    data = [[data_hora_hdr, status_hdr, pedido_hdr, cliente_hdr, municipio_hdr, peso_liq_hdr, veiculo_hdr, obs_hdr]]

    for p in pedidos:
        horario = str(p.retirada_horario or "").strip()
        data_hora_txt = f"{data_str} {horario}" if horario else f"{data_str}"
        data_hora_p = Paragraph(data_hora_txt, style_wrapped)

        status_p = Paragraph(str(p.status or "").strip() or "Pendente", style_wrapped)

        supra_text = str(p.pedido_supra or "").strip()
        pedido_txt = f"{p.id_pedido} / {supra_text}" if supra_text and supra_text != "---" else f"{p.id_pedido}"
        pedido_p = Paragraph(pedido_txt, style_wrapped)

        cod = str(p.codigo_cliente or "").strip()
        if not cod or "nao cadastrado" in cod.lower() or "não cadastrado" in cod.lower():
            cod = "Não Cadastrado"
        nome_cli = clean_client_name(p.cliente)
        fantasia = str(p.nome_fantasia or "").strip()
        cliente_txt = f"{cod} - {nome_cli}"
        if fantasia:
            cliente_txt += f" ({fantasia})"
        cliente_p = Paragraph(cliente_txt, style_wrapped)

        cidade_p = Paragraph(str(p.cidade or ""), style_wrapped)
        peso_liq_val = getattr(p, 'peso_liquido_total', None)
        if peso_liq_val is None:
            peso_liq_val = getattr(p, 'peso_total_kg', 0.0) or 0.0
        peso_liq_txt = Paragraph(_br_number(peso_liq_val, 0), style_wrapped)

        ret_resp = "Terceiro" if (p.retirada_tipo or "").upper() == "TERCEIRO" else "Cliente"
        if ret_resp == "Terceiro" and p.retirada_nome_terceiro:
            ret_resp = f"Terceiro: {p.retirada_nome_terceiro}"
        
        ret_veic = ""
        if p.retirada_veiculo_placa:
            ret_veic = f"{p.retirada_veiculo_modelo or ''} ({p.retirada_veiculo_placa})"
        elif p.retirada_veiculo_modelo:
            ret_veic = f"{p.retirada_veiculo_modelo}"
        else:
            ret_veic = "-"
        veic_txt = f"{ret_resp} | {ret_veic}"
        veiculo_p = Paragraph(veic_txt, style_wrapped)

        obs_p = Paragraph(str(p.obs_carga or "").strip() or "---", style_wrapped)

        data.append([
            data_hora_p,
            status_p,
            pedido_p,
            cliente_p,
            cidade_p,
            peso_liq_txt,
            veiculo_p,
            obs_p
        ])

    table = Table(data, colWidths=[2.8*cm, 2.0*cm, 2.5*cm, 7.5*cm, 2.5*cm, 1.8*cm, 4.2*cm, 5.0*cm], repeatRows=1)
    style = TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SUPRA_BAR),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ('ALIGN', (5, 0), (5, -1), 'RIGHT'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
    ])
    for i in range(1, len(data)):
        if i % 2 == 0: style.add('BACKGROUND', (0, i), (-1, i), SUPRA_BG_LIGHT)
    
    table.setStyle(style)
    tw, th = table.wrap(width - 1.4*cm, height)
    table.drawOn(c, 0.7*cm, y - th)

    c.showPage()
    c.save()
    buffer.seek(0)
    return buffer.read()


def gerar_pdf_resumo_produtos_retirada(db, retirada_id: int) -> bytes:
    sql_resumo = text("""SELECT 
            i.codigo as item_codigo,
            MAX(i.nome) as item_nome,
            SUM(i.quantidade) as qtd_total,
            MAX(i.embalagem) as item_embalagem,
            MAX(COALESCE(prod.estoque_disponivel, 0)) AS estoque_disponivel,
            MAX(COALESCE(prod.estoque_futuro, 0)) AS estoque_futuro,
            MAX(CAST(prod.peso AS FLOAT)) AS peso_unitario,
            MAX(CAST(COALESCE(prod.peso_bruto, prod.peso, 0) AS FLOAT)) AS peso_bruto_unitario,
            CAST(SUM(i.quantidade * COALESCE(prod.peso, 0)) AS FLOAT) AS peso_liquido_total,
            CAST(SUM(i.quantidade * COALESCE(prod.peso_bruto, prod.peso, 0)) AS FLOAT) AS peso_bruto_total,
            MAX(COALESCE(NULLIF(prod.fornecedor, ''), NULLIF(p.fornecedor, ''))) AS filial
        FROM tb_retiradas_pedidos rp
        JOIN tb_pedidos p ON rp.numero_pedido = p.id_pedido::text
        JOIN tb_pedidos_itens i ON i.id_pedido = p.id_pedido
        LEFT JOIN (
            SELECT codigo_supra, 
                   MAX(CAST(peso AS FLOAT)) as peso, 
                   MAX(CAST(peso_bruto AS FLOAT)) as peso_bruto, 
                   MAX(estoque_disponivel) as estoque_disponivel, 
                   MAX(estoque_futuro) as estoque_futuro,
                   MAX(fornecedor) as fornecedor
            FROM t_cadastro_produto_v2
            GROUP BY codigo_supra
        ) prod ON prod.codigo_supra = i.codigo
        WHERE rp.id_retirada = :rid
        GROUP BY i.codigo, i.nome
        HAVING SUM(i.quantidade) > 0
        ORDER BY peso_liquido_total DESC""")
    produtos = db.execute(sql_resumo, {"rid": retirada_id}).mappings().all()
    retirada = db.execute(text("SELECT * FROM tb_retiradas WHERE id = :rid"), {"rid": retirada_id}).mappings().first()
    if not retirada: return None

    buffer = io.BytesIO()
    pagesize = A4
    c = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize

    total_liq = sum(p["peso_liquido_total"] or 0.0 for p in produtos)
    total_bruto = sum(p["peso_bruto_total"] or 0.0 for p in produtos)

    filiais = []
    for p in produtos:
        f = (p.get('filial') if hasattr(p, 'get') else None) or getattr(p, 'filial', None)
        if f and str(f).strip() and str(f).strip() not in filiais:
            filiais.append(str(f).strip())
    filial_str = " / ".join(filiais) if filiais else "DISPET DISTRIBUIDORA"

    y = _draw_header(c, width, height, "RESUMO DE PRODUTOS (RETIRADA)")
    c.setFont("Helvetica-Bold", 10)
    c.setFillColor(colors.black)
    c.drawString(0.7*cm, y, f"Filial: {filial_str}")
    c.drawString(7.0*cm, y, f"RETIRADA Nº: {retirada.get('numero_retirada') or ''}")
    
    data_retirada = retirada.get('data_retirada')
    data_str = data_retirada.strftime('%d/%m/%Y') if data_retirada else '____/____/____'
    c.drawRightString(width - 0.7*cm, y, f"DATA RETIRADA: {data_str}")
    y -= 0.5*cm

    c.setFont("Helvetica-Bold", 9)
    c.drawString(7.0*cm, y, f"TOTAL P. LÍQ: {_br_number(total_liq, 0)} kg   |   TOTAL P. BRUTO: {_br_number(total_bruto, 0)} kg")
    y -= 0.8*cm

    data = [["CÓDIGO", "DESCRIÇÃO", "Peso\nEMB.", "Emb.", "QTD", "P. LÍQ"]]
    
    for p in produtos:
        peso_unit = p["peso_unitario"] or 0.0
        data.append([
            p["item_codigo"] or "",
            p["item_nome"] or "",
            _br_number(peso_unit, 3),
            p["item_embalagem"] or "",
            _br_number(p["qtd_total"], 0),
            _br_number(p["peso_liquido_total"], 0)
        ])

    table = Table(data, colWidths=[2.2*cm, 9.8*cm, 1.8*cm, 1.8*cm, 1.8*cm, 2.2*cm], repeatRows=1)
    style = TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SUPRA_BAR),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ('ALIGN', (2, 0), (2, -1), 'RIGHT'),
        ('ALIGN', (4, 0), (5, -1), 'RIGHT'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, 0), 8),
    ])
    for i in range(1, len(data)):
        if i % 2 == 0: style.add('BACKGROUND', (0, i), (-1, i), SUPRA_BG_LIGHT)
    
    table.setStyle(style)
    tw, th = table.wrap(width - 1.4*cm, height)
    table.drawOn(c, 0.7*cm, y - th)

    c.showPage()
    c.save()
    buffer.seek(0)
    return buffer.read()


def gerar_pdf_romaneio_novo(db, carga_id: int) -> bytes:
    buffer = io.BytesIO()
    pagesize = A4
    c = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize
    
    # 1. Fetch Carga
    sql_carga = text("SELECT * FROM tb_cargas WHERE id = :cid")
    carga = db.execute(sql_carga, {"cid": carga_id}).mappings().first()
    if not carga: return None

    data_str = carga['data_carregamento'].strftime('%d/%m/%Y') if carga['data_carregamento'] else "___/___/___"
    
    y = _draw_header(c, width, height, "CONFERENCIA CARGA E DESCARGA", f"Carga #{carga.get('numero_carga') or carga.get('id')} | Data: {data_str}")
    
    # 2. Fetch Orders
    sql_pedidos = text("""
        SELECT cp.ordem_carregamento, p.id_pedido, p.cliente, p.codigo_cliente, c.cadastro_nome_cliente, c.entrega_municipio, c.cadastro_nome_fantasia,
               c.entrega_endereco, c.entrega_bairro, c.entrega_estado, c.entrega_cep,
               c.recebimento_celular, c.recebimento_nome
        FROM tb_cargas_pedidos cp
        JOIN tb_pedidos p ON cp.numero_pedido = p.id_pedido::text
        LEFT JOIN public.t_cadastro_cliente_v2 c ON c.cadastro_codigo_da_empresa::text = p.codigo_cliente
        WHERE cp.id_carga = :cid
        ORDER BY CASE WHEN cp.ordem_carregamento IS NOT NULL AND cp.ordem_carregamento > 0 THEN 0 ELSE 1 END,
                 cp.ordem_carregamento DESC NULLS LAST,
                 p.id_pedido DESC
    """)
    pedidos = db.execute(sql_pedidos, {"cid": carga_id}).mappings().all()
    
    for p in pedidos:
        if y < 8 * cm:
            c.showPage()
            y = _draw_header(c, width, height, "CONFERENCIA CARGA E DESCARGA", f"Carga #{carga.get('numero_carga') or carga.get('id')} | Data: {data_str}")
        
        c.setFont("Helvetica-Bold", 10)
        c.setFillColor(SUPRA_TEXT)
        fantasia = f" ({p['cadastro_nome_fantasia']})" if p.get('cadastro_nome_fantasia') else ""
        import re
        nome_cliente = p.get('cadastro_nome_cliente') or p['cliente']
        nome_cliente = re.sub(r'\s*-\s*\d{2,3}\.\d{3}\.\d{3}.*$', '', nome_cliente)
        codigo_str = f" [Cód: {p['codigo_cliente']}]" if p.get('codigo_cliente') else ""
        ordem_val = p.get('ordem_carregamento')
        ordem_str = f"[Ordem: {ordem_val}] " if ordem_val is not None and str(ordem_val).strip() != '' else ""
        c.drawString(1.0*cm, y, f"{ordem_str}[Pedido #{p['id_pedido']}]{codigo_str} - Cliente: {nome_cliente}{fantasia}")
        y -= 0.5*cm
        c.setFont("Helvetica", 8)
        endereco = f"Endereço: {p['entrega_endereco'] or ''} - {p['entrega_bairro'] or ''}, {p['entrega_municipio'] or ''}/{p['entrega_estado'] or ''} - CEP: {p['entrega_cep'] or ''}"
        c.drawString(1.0*cm, y, endereco)
        y -= 0.4*cm
        contato = f"Contato: {p['recebimento_celular'] or ''} - Falar com {p['recebimento_nome'] or ''}"
        c.drawString(1.0*cm, y, contato)
        y -= 0.5*cm
        
        # Fetch items
        sql_itens = text("""
            SELECT i.codigo, COALESCE(prod.nome_produto, i.nome) as nome, i.quantidade, prod.unidade,
                   (i.quantidade * COALESCE(prod.peso, 0)) as peso_liquido
            FROM tb_pedidos_itens i
            LEFT JOIN (
                SELECT codigo_supra,
                       MAX(nome_produto) as nome_produto,
                       MAX(unidade) as unidade,
                       MAX(CAST(peso AS FLOAT)) as peso
                FROM t_cadastro_produto_v2
                GROUP BY codigo_supra
            ) prod ON prod.codigo_supra = i.codigo
            WHERE i.id_pedido = :pid AND i.quantidade > 0
            ORDER BY peso_liquido DESC
        """)
        itens = db.execute(sql_itens, {"pid": p['id_pedido']}).mappings().all()
        
        total_peso = sum(i['peso_liquido'] for i in itens)
        total_peso_str = _br_number(total_peso, 0)
        total_qtd = sum(i['quantidade'] for i in itens)
        total_qtd_str = _br_number(total_qtd, 0)
        
        data = [["Cód", "Produto", f"Qtd\nTotal: {total_qtd_str}", "Unid", f"Peso L.\nTotal: {total_peso_str} kg", "Observações"]]
        for i in itens:
            data.append([str(i['codigo']), str(i['nome'] or ''), _br_number(i['quantidade'], 0), str(i['unidade'] or ''), f"{_br_number(i['peso_liquido'], 0)} kg", ""])
        
        t = Table(data, colWidths=[1.5*cm, 7.5*cm, 1.8*cm, 1.2*cm, 2.2*cm, 4.8*cm])
        t.setStyle(TableStyle([
            ('BACKGROUND', (0,0), (-1,0), SUPRA_BAR),
            ('TEXTCOLOR', (0,0), (-1,0), colors.white),
            ('ALIGN', (0,0), (-1,-1), 'LEFT'),
            ('FONTNAME', (0,0), (-1,0), 'Helvetica-Bold'),
            ('BOTTOMPADDING', (0,0), (-1,0), 4),
            ('BACKGROUND', (0,1), (-1,-1), SUPRA_BG_LIGHT),
            ('GRID', (0,0), (-1,-1), 0.5, colors.grey),
            ('FONTSIZE', (0,0), (-1,-1), 7)
        ]))
        tw, th = t.wrap(width, height)
        t.drawOn(c, 1.0*cm, y - th)
        y -= (th + 0.5*cm)
        
        # Add visual separator and extra space
        c.setStrokeColor(colors.lightgrey)
        c.setDash(2, 2)
        c.line(1.0*cm, y, width - 1.0*cm, y)
        c.setDash() # reset
        y -= 0.5*cm
    
    c.showPage()
    c.save()
    buffer.seek(0)
    return buffer.getvalue()

def gerar_pdf_resumo_produtos_novo(db, carga_id: int) -> bytes:
    buffer = io.BytesIO()
    pagesize = A4
    c = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize
    
    sql_carga = text("SELECT * FROM tb_cargas WHERE id = :cid")
    carga = db.execute(sql_carga, {"cid": carga_id}).mappings().first()
    if not carga: return None

    data_str = carga['data_carregamento'].strftime('%d/%m/%Y') if carga['data_carregamento'] else "___/___/___"
    y = _draw_header(c, width, height, "Resumo de Produtos", f"Carga #{carga.get('numero_carga') or carga.get('id')} | Data: {data_str}")
    
    sql_itens = text("""
        SELECT i.codigo, MAX(COALESCE(prod.nome_produto, i.nome)) as nome, SUM(i.quantidade) as qtd, MAX(prod.unidade) as unidade,
               SUM(i.quantidade * COALESCE(prod.peso, 0)) as peso_liquido
        FROM tb_cargas_pedidos cp
        JOIN tb_pedidos_itens i ON cp.numero_pedido = i.id_pedido::text
        LEFT JOIN (
            SELECT codigo_supra,
                   MAX(nome_produto) as nome_produto,
                   MAX(unidade) as unidade,
                   MAX(CAST(peso AS FLOAT)) as peso
            FROM t_cadastro_produto_v2
            GROUP BY codigo_supra
        ) prod ON prod.codigo_supra = i.codigo
        WHERE cp.id_carga = :cid AND i.quantidade > 0
        GROUP BY i.codigo
        ORDER BY peso_liquido DESC
    """)
    itens = db.execute(sql_itens, {"cid": carga_id}).mappings().all()
    
    sql_pedidos = text("SELECT count(*) as qtd FROM tb_cargas_pedidos WHERE id_carga = :cid")
    qtd_pedidos = db.execute(sql_pedidos, {"cid": carga_id}).scalar()
    
    c.setFont("Helvetica-Bold", 11)
    c.setFillColor(SUPRA_TEXT)
    c.drawString(1.0*cm, y, f"Total de Pedidos nesta Carga: {qtd_pedidos}")
    y -= 0.6*cm
    
    total_peso = sum(i['peso_liquido'] for i in itens)
    total_peso_str = _br_number(total_peso, 0)
    total_qtd = sum(i['qtd'] for i in itens)
    total_qtd_str = _br_number(total_qtd, 0)
    
    data = [["Conferido", "Cód", "Descrição do Produto", f"Qtd Total:\n{total_qtd_str}", "Unid", f"Peso L.\nTotal: {total_peso_str} kg"]]
    for i in itens:
        data.append(["[   ]", str(i['codigo']), str(i['nome'] or ''), _br_number(i['qtd'], 0), str(i['unidade'] or ''), f"{_br_number(i['peso_liquido'], 0)} kg"])
    
    t = Table(data, colWidths=[2.5*cm, 1.8*cm, 8.2*cm, 3.2*cm, 1.2*cm, 2.1*cm])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), SUPRA_BAR),
        ('TEXTCOLOR', (0,0), (-1,0), colors.white),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('ALIGN', (0,0), (0,-1), 'CENTER'),
        ('ALIGN', (3,0), (3,-1), 'CENTER'),
        ('FONTNAME', (0,0), (-1,0), 'Helvetica-Bold'),
        ('BOTTOMPADDING', (0,0), (-1,0), 6),
        ('BACKGROUND', (0,1), (-1,-1), SUPRA_BG_LIGHT),
        ('GRID', (0,0), (-1,-1), 0.5, colors.grey),
        ('FONTSIZE', (0,0), (-1,-1), 8)
    ]))
    tw, th = t.wrap(width, height)
    t.drawOn(c, 1.0*cm, y - th)
    y -= (th + 1.0*cm)
    
    # Assinaturas
    c.setFont("Helvetica", 9)
    c.drawString(1.0*cm, y, "Assinatura do Conferente: _____________________________________________")
    y -= 1.0*cm
    c.drawString(1.0*cm, y, "Assinatura do Motorista: _____________________________________________")
    
    c.showPage()
    c.save()
    buffer.seek(0)
    return buffer.getvalue()

def gerar_pdf_romaneio_retirada_lote(db, retiradas_ids: list) -> bytes:
    buffer = io.BytesIO()
    pagesize = A4
    c = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize
    
    if not retiradas_ids: return None

    sql_ret = text("""
        SELECT id, numero_retirada, data_retirada 
        FROM tb_retiradas 
        WHERE id = ANY(:ids)
        ORDER BY id DESC
    """)
    retiradas = db.execute(sql_ret, {"ids": retiradas_ids}).mappings().all()
    
    for ret in retiradas:
        data_str = ret['data_retirada'].strftime('%d/%m/%Y') if ret['data_retirada'] else "___/___/___"
        y = _draw_header(c, width, height, "Ordem de Retirada", f"Retirada #{ret['numero_retirada']} | Data: {data_str}")
        
        sql_pedidos = text("""
            SELECT p.id_pedido, p.cliente, p.codigo_cliente, c.cadastro_nome_cliente, c.entrega_endereco, c.entrega_bairro, c.entrega_municipio, c.entrega_estado, c.entrega_cep, c.recebimento_celular, c.recebimento_nome,
                   rp.retirada_nome_terceiro, rp.retirada_veiculo_placa, rp.retirada_veiculo_modelo
            FROM tb_retiradas_pedidos rp
            JOIN tb_pedidos p ON rp.numero_pedido = p.id_pedido::text
            LEFT JOIN public.t_cadastro_cliente_v2 c ON c.cadastro_codigo_da_empresa::text = p.codigo_cliente
            WHERE rp.id_retirada = :rid
        """)
        pedidos = db.execute(sql_pedidos, {"rid": ret['id']}).mappings().all()
        
        motorista = 'Não informado'
        placa = 'Não informada'
        
        if pedidos:
            p = pedidos[0]
            c.setFont("Helvetica-Bold", 10)
            c.setFillColor(SUPRA_TEXT)
            import re
            nome_cliente = p.get('cadastro_nome_cliente') or p['cliente']
            nome_cliente = re.sub(r'\s*-\s*\d{2,3}\.\d{3}\.\d{3}.*$', '', nome_cliente)
            codigo_str = f" [Cód: {p['codigo_cliente']}]" if p.get('codigo_cliente') else ""
            c.drawString(1.0*cm, y, f"[Pedido #{p['id_pedido']}]{codigo_str} - Cliente/Fornecedor: {nome_cliente}")
            y -= 0.5*cm
            c.setFont("Helvetica", 8)
            endereco = f"Endereço: {p['entrega_endereco'] or ''} - {p['entrega_bairro'] or ''}, {p['entrega_municipio'] or ''}/{p['entrega_estado'] or ''} - CEP: {p['entrega_cep'] or ''}"
            c.drawString(1.0*cm, y, endereco)
            y -= 0.4*cm
            contato = f"Contato: {p['recebimento_celular'] or ''} - Falar com {p['recebimento_nome'] or ''}"
            c.drawString(1.0*cm, y, contato)
            y -= 0.8*cm
            motorista = p['retirada_nome_terceiro'] or 'Não informado'
            placa = p['retirada_veiculo_placa'] or 'Não informada'
        else:
            c.setFont("Helvetica", 10)
            c.drawString(1.0*cm, y, "Nenhum pedido associado a esta retirada.")
            y -= 0.8*cm

        c.setFont("Helvetica-Bold", 9)
        c.drawString(1.0*cm, y, "DADOS DO VEÍCULO PARA RETIRADA:")
        y -= 0.4*cm
        c.setFont("Helvetica", 9)
        c.drawString(1.0*cm, y, f"Motorista Autorizado: {motorista}")
        y -= 0.4*cm
        c.drawString(1.0*cm, y, f"Placa do Veículo: {placa}")
        y -= 0.8*cm
        
        sql_itens = text("""
            SELECT i.codigo, COALESCE(prod.nome_produto, i.nome) as nome, i.quantidade, prod.unidade
            FROM tb_retiradas_pedidos rp
            JOIN tb_pedidos_itens i ON rp.numero_pedido = i.id_pedido::text
            LEFT JOIN (
                SELECT codigo_supra,
                       MAX(nome_produto) as nome_produto,
                       MAX(unidade) as unidade
                FROM t_cadastro_produto_v2
                GROUP BY codigo_supra
            ) prod ON prod.codigo_supra = i.codigo
            WHERE rp.id_retirada = :rid AND i.quantidade > 0
        """)
        itens = db.execute(sql_itens, {"rid": ret['id']}).mappings().all()
        
        data = [["Cód", "Descrição do Produto", "Qtd a Retirar", "Unid", "Conferido"]]
        for i in itens:
            data.append([str(i['codigo']), str(i['nome'] or ''), _br_number(i['quantidade'], 0), str(i['unidade'] or ''), "[    ]"])
        
        if len(data) > 1:
            t = Table(data, colWidths=[2*cm, 10*cm, 2.5*cm, 1.5*cm, 3*cm])
            t.setStyle(TableStyle([
                ('BACKGROUND', (0,0), (-1,0), SUPRA_BAR),
                ('TEXTCOLOR', (0,0), (-1,0), colors.white),
                ('ALIGN', (0,0), (-1,-1), 'LEFT'),
                ('ALIGN', (2,0), (2,-1), 'CENTER'),
                ('ALIGN', (4,0), (4,-1), 'CENTER'),
                ('FONTNAME', (0,0), (-1,0), 'Helvetica-Bold'),
                ('BOTTOMPADDING', (0,0), (-1,0), 6),
                ('BACKGROUND', (0,1), (-1,-1), SUPRA_BG_LIGHT),
                ('GRID', (0,0), (-1,-1), 0.5, colors.grey),
                ('FONTSIZE', (0,0), (-1,-1), 7)
            ]))
            tw, th = t.wrap(width, height)
            t.drawOn(c, 1.0*cm, y - th)
            y -= (th + 1.0*cm)
        
        c.setFont("Helvetica", 9)
        c.drawString(1.0*cm, y, "Assinatura de quem Separou: _____________________________________________")
        y -= 1.0*cm
        c.drawString(1.0*cm, y, f"Assinatura de quem Retirou ({motorista}): ________________________________________")
        y -= 1.0*cm
        c.drawString(1.0*cm, y, "Data/Hora da Saída: ___/___/___ às ___:___")
        
        c.showPage()
        
    c.save()
    buffer.seek(0)
    return buffer.getvalue()

def gerar_pdf_resumo_produtos_retirada_lote(db, retiradas_ids: list) -> bytes:
    buffer = io.BytesIO()
    pagesize = A4
    c = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize
    
    if not retiradas_ids: return None

    y = _draw_header(c, width, height, "Resumo de Retiradas", f"Lote de {len(retiradas_ids)} retiradas")
    
    sql_itens = text("""
        SELECT i.codigo, MAX(COALESCE(prod.nome_produto, i.nome)) as nome, SUM(i.quantidade) as qtd, MAX(prod.unidade) as unidade,
               SUM(i.quantidade * COALESCE(prod.peso, 0)) as peso_liquido
        FROM tb_retiradas_pedidos rp
        JOIN tb_pedidos_itens i ON rp.numero_pedido = i.id_pedido::text
        LEFT JOIN (
            SELECT codigo_supra,
                   MAX(nome_produto) as nome_produto,
                   MAX(unidade) as unidade,
                   MAX(CAST(peso AS FLOAT)) as peso
            FROM t_cadastro_produto_v2
            GROUP BY codigo_supra
        ) prod ON prod.codigo_supra = i.codigo
        WHERE rp.id_retirada = ANY(:ids) AND i.quantidade > 0
        GROUP BY i.codigo
        ORDER BY peso_liquido DESC
    """)
    itens = db.execute(sql_itens, {"ids": retiradas_ids}).mappings().all()
    
    c.setFont("Helvetica-Bold", 11)
    c.setFillColor(SUPRA_TEXT)
    c.drawString(1.0*cm, y, f"Total de Retiradas Neste Lote: {len(retiradas_ids)}")
    y -= 0.6*cm
    
    total_peso = sum(i['peso_liquido'] for i in itens)
    total_peso_str = _br_number(total_peso, 0)
    total_qtd = sum(i['qtd'] for i in itens)
    total_qtd_str = _br_number(total_qtd, 0)
    
    data = [["Conferido", "Cód", "Descrição do Produto", f"Qtd Total:\n{total_qtd_str}", "Unid", f"Peso L.\nTotal: {total_peso_str} kg"]]
    for i in itens:
        data.append(["[   ]", str(i['codigo']), str(i['nome'] or ''), _br_number(i['qtd'], 0), str(i['unidade'] or ''), f"{_br_number(i['peso_liquido'], 0)} kg"])
    
    t = Table(data, colWidths=[2.5*cm, 1.8*cm, 8.2*cm, 3.2*cm, 1.2*cm, 2.1*cm])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), SUPRA_BAR),
        ('TEXTCOLOR', (0,0), (-1,0), colors.white),
        ('ALIGN', (0,0), (-1,-1), 'LEFT'),
        ('ALIGN', (0,0), (0,-1), 'CENTER'),
        ('ALIGN', (3,0), (3,-1), 'CENTER'),
        ('FONTNAME', (0,0), (-1,0), 'Helvetica-Bold'),
        ('BOTTOMPADDING', (0,0), (-1,0), 6),
        ('BACKGROUND', (0,1), (-1,-1), SUPRA_BG_LIGHT),
        ('GRID', (0,0), (-1,-1), 0.5, colors.grey),
        ('FONTSIZE', (0,0), (-1,-1), 8)
    ]))
    tw, th = t.wrap(width, height)
    t.drawOn(c, 1.0*cm, y - th)
    y -= (th + 1.0*cm)
    
    # Assinaturas
    c.setFont("Helvetica", 9)
    c.drawString(1.0*cm, y, "Assinatura do Conferente: _____________________________________________")
    
    c.showPage()
    c.save()
    buffer.seek(0)
    return buffer.getvalue()
