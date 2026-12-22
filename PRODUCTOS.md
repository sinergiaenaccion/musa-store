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

### Galería de fotos

Para mostrar más fotos del mismo producto, agregá el campo `gallery` con la lista de rutas. La primera foto de la lista suele ser la portada, y `image` debe apuntar a la foto principal:

```json
"image": "assets/products/mi-producto/02.webp",
"gallery": [
  "assets/products/mi-producto/01.webp",
  "assets/products/mi-producto/02.webp"
]
```

- Si `gallery` tiene una sola foto o no existe, la tarjeta no muestra miniaturas.
- Usá `.webp` de hasta 1200 px de ancho para que la página cargue rápido.

Los campos de peso y dimensiones pueden volver a utilizarse para futuras cotizaciones con Correo Argentino, Andreani o PUDO.
## Variantes (color o modelo)

Cada color o modelo es una fila propia en `data/products.json`, con su `id`, `price` y `stock`. Las variantes de un mismo producto comparten estos campos:

- `group`: el id base del producto (por ejemplo `MUSA-G01`).
- `variantType`: `Color` o `Modelo`.
- `variantLabel`: lo que ve la clienta en el botón (por ejemplo `Rosa`).

La tienda junta las variantes en una sola tarjeta con botones de color. Si una variante tiene `stock: 0`, aparece tachada y no se puede agregar a la bolsa. Para publicar una variante, poné `active: true`.

## Mercado Pago lee este mismo archivo

`api/create-preference.js` toma el nombre, el precio y el stock desde `data/products.json`. Cualquier producto activo se puede pagar con Mercado Pago sin tocar ese archivo, y nunca se cobra más unidades que el stock cargado.

## Costos

Los costos y márgenes **no** van en este repositorio, porque es público. Están en el panel privado de stock (Google Sheet de Musa).

## Portada (carrusel de nuevos ingresos)

El carrusel de la portada y la sección "Regalos por precio" se arman solos desde `data/products.json`.
Para cambiar qué productos salen en el carrusel, editá la lista `HERO_SLIDES` en `app.js` (código del producto o de su grupo + etiqueta).
Solo aparecen productos activos, con foto y con stock.
