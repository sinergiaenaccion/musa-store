# Cargar productos en MUSA ♡

El catálogo público de MUSA incluye **productos digitales y físicos**. Los físicos se publican cuando están disponibles para la venta (con su `stock` mayor a 0).

Los productos activos viven en `data/products.json`. Usá `active: false` para ocultar un producto sin borrarlo.

## Para agregar un workbook digital

Copiá uno de los objetos existentes y completá:

- `id`: código único, por ejemplo `MUSA-D09`.
- `name`: nombre visible.
- `price`: precio de venta en pesos.
- `category`: actualmente `digital`.
- `badge`: etiqueta de la tarjeta.
- `sub`: descripción corta.
- `description`: explicación comercial del workbook.
- `includes`: lista breve de lo que incluye.
- `pages`: cantidad de páginas.
- `image`: portada pública.
- `digital`: `true`.
- `active`: usar `false` para ocultarlo sin borrarlo.

La entrega del PDF no se configura en este archivo. El backend usa las variables privadas `MUSA_PDF_URL_MUSA_D01` … `D08`.

## Productos físicos

Para un producto físico completá también `stock`, `category`, `note` (aclaraciones importantes, por ejemplo qué no incluye) y las imágenes en `assets/products/`. Los costos internos no se cargan en este archivo porque es público.

Los campos de peso y dimensiones pueden volver a utilizarse para futuras cotizaciones con Correo Argentino, Andreani o PUDO.