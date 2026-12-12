// Aviso de privacidad (Ley Orgánica de Protección de Datos Personales del Ecuador, LOPDP).
import { html, mount } from '../dom';
import { pageHead } from '../components';
import type { ViewContext } from '../router';

export function privacidadView({ root }: ViewContext) {
  mount(
    root,
    html`${pageHead('Aviso de privacidad', 'Cómo cuidamos tus datos personales.')}
      <article class="card prose legal">
        <h2>Qué datos pedimos y para qué</h2>
        <p>Para coordinar ayuda pedimos lo mínimo: un nombre de contacto, un teléfono, la provincia y el cantón, y, si quieres, una dirección o una ubicación en el mapa y fotos. Si creas una cuenta, también tu correo y una contraseña (que guardamos cifrada).</p>
        <p>Usamos estos datos solo para que quien ofrece y quien necesita ayuda puedan coordinar la entrega, para verificar que las publicaciones sean reales y para producir estadísticas sin datos personales.</p>

        <h2>Qué es público y qué no</h2>
        <ul>
          <li><b>Público:</b> el título, la descripción, los productos y cantidades, la provincia, el cantón, la parroquia o barrio y una zona aproximada en el mapa (alrededor de 1 km). También el nombre de las organizaciones.</li>
          <li><b>Nunca público:</b> tu nombre, tu teléfono, tu correo, tu dirección exacta, tu ubicación exacta y las fotos de evidencia de las entregas.</li>
          <li><b>Solo para la otra parte:</b> si lo autorizas al publicar, tu teléfono y dirección se muestran a quien tenga un compromiso aceptado contigo, solo para coordinar esa entrega.</li>
          <li><b>Equipo de verificación:</b> puede ver los datos de contacto para confirmar que la necesidad es real y atender denuncias. Cada revisión queda registrada.</li>
        </ul>

        <h2>Fotos</h2>
        <p>Las fotos se reducen en tu teléfono antes de enviarse y se les quitan los datos ocultos (como la ubicación GPS). Evita fotos con caras, documentos o placas de vehículos, sobre todo de niñas, niños y adolescentes.</p>

        <h2>Lo que se guarda en tu teléfono</h2>
        <p>Para que la siguiente publicación sea más rápida, tu teléfono recuerda el lugar y el contacto de la última (provincia, cantón, barrio, dirección, nombre y teléfono). Se quedan en el teléfono: no se publican ni se comparten. Si usas un teléfono prestado o compartido, desmarca «Recordar mi lugar y contacto en este teléfono» al publicar y se borran. Los enlaces de gestión de lo que publicas sin cuenta también se guardan en el teléfono.</p>

        <h2>Base legal</h2>
        <p>Tratamos tus datos con tu consentimiento, que das al marcar la casilla del formulario, y para proteger intereses vitales de personas afectadas por una emergencia.</p>

        <h2>Cuánto tiempo los guardamos</h2>
        <p>Mientras la publicación esté activa y el tiempo necesario para cerrar las entregas y responder denuncias. Al eliminar tu cuenta borramos tu nombre, correo y teléfono; lo entregado queda en las estadísticas sin datos personales.</p>

        <h2>Tus derechos</h2>
        <p>Puedes acceder a tus datos, corregirlos, pedir que se eliminen u oponerte a su uso. Desde «Mi espacio» puedes editar tus datos, cerrar tus publicaciones o eliminar tu cuenta. Si publicaste sin cuenta, usa tu enlace de gestión. Para cualquier otra solicitud, usa «Denunciar» sobre la publicación y elige «Expone datos personales»: el equipo la atenderá.</p>

        <h2>Seguridad</h2>
        <p>La conexión es cifrada, las contraseñas y enlaces de gestión se guardan cifrados y el acceso del equipo queda registrado. Nunca te pediremos datos bancarios ni contraseñas por mensaje.</p>

        <h2>En una emergencia</h2>
        <p>Esta plataforma coordina ayuda comunitaria; no reemplaza a los servicios de emergencia. Si hay riesgo para la vida, llama al <a href="tel:911"><b>911</b></a>.</p>
      </article>`,
  );
}
