import { chromium } from 'playwright';
import fs from 'fs';
import dotenv from 'dotenv';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
dotenv.config();

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
console.log('SUPABASE_URL:', process.env.SUPABASE_URL);
console.log('SUPABASE_KEY:', process.env.SUPABASE_KEY);

// Función para cerrar el modal de comisiones
async function closeCommissionsModal(page) {
    const closeModalSelector = 'a.tw-text-sm.ng-star-inserted'; // Selector para "Cerrar y no volver a mostrar"
    try {
        await page.waitForSelector(closeModalSelector, { state: 'visible', timeout: 10000 });
        console.log('Modal de comisiones detectado, intentando cerrar...');
        await page.click(closeModalSelector);
        console.log('Modal de comisiones cerrado.');
    } catch (error) {
        console.log('No se detectó el modal de comisiones.');
    }
}

// Función para manejar el survey (Saltar, Saltar, Cerrar)
async function handleSurvey(page) {
    const skipSurveySelector = 'button.css-15a5wy5'; // Selector para "Saltar"
    const closeSurveySelector = 'button.css-meobdt'; // Selector para "Cerrar"

    // Primera pantalla: Saltar
    try {
        await page.waitForSelector(skipSurveySelector, { state: 'visible', timeout: 10000 });
        console.log('Primera pantalla del survey detectada, intentando saltar...');
        await page.click(skipSurveySelector);
        console.log('Primera pantalla del survey saltada.');
    } catch (error) {
        console.log('No se detectó la primera pantalla del survey.');
    }

    // Segunda pantalla: Saltar
    try {
        await page.waitForSelector(skipSurveySelector, { state: 'visible', timeout: 10000 });
        console.log('Segunda pantalla del survey detectada, intentando saltar...');
        await page.click(skipSurveySelector);
        console.log('Segunda pantalla del survey saltada.');
    } catch (error) {
        console.log('No se detectó la segunda pantalla del survey.');
    }

    // Tercera pantalla: Cerrar
    try {
        await page.waitForSelector(closeSurveySelector, { state: 'visible', timeout: 10000 });
        console.log('Tercera pantalla del survey detectada, intentando cerrar...');
        await page.click(closeSurveySelector);
        console.log('Tercera pantalla del survey cerrada.');
    } catch (error) {
        console.log('No se detectó la tercera pantalla del survey.');
    }
}

// Función para descargar el archivo Excel
async function downloadExcel(page) {
    try {
        console.log('Buscando el botón de descarga de movimientos...');
        const downloadButtonLocator = page.locator('button.p-button-text.p-button-outlined:has-text("Descargar movimientos")');
        await downloadButtonLocator.waitFor({ state: 'visible', timeout: 15000 });

        if (!(await downloadButtonLocator.isEnabled())) {
            throw new Error('El botón de descarga está deshabilitado.');
        }

        console.log('Botón de descarga encontrado y habilitado.');

        const [download] = await Promise.all([
            page.waitForEvent('download'),
            downloadButtonLocator.click()
        ]);

        const downloadPath = path.join(process.cwd(), 'movimientos.xlsx');
        await download.saveAs(downloadPath);

        if (fs.existsSync(downloadPath)) {
            console.log(`Archivo descargado correctamente en: ${downloadPath}`);

            // Subir el archivo a Supabase
            await uploadToSupabase(downloadPath);
        } else {
            throw new Error('El archivo no se guardó correctamente.');
        }

    } catch (error) {
        console.error('Error al descargar el archivo Excel:', error);
        throw error;
    }
}

async function uploadToSupabase(filePath) {
    const fileBuffer = fs.readFileSync(filePath);
    const fileName = `public/movimientos_${Date.now()}.xlsx`; // Guardar en la carpeta public

    const { data, error } = await supabase
        .storage
        .from('excel') // Reemplaza con el nombre de tu bucket en Supabase
        .upload(`${fileName}`, fileBuffer, {
            contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });

    if (error) {
        console.error('Error al subir el archivo a Supabase:', error);
        throw error;
    }

    console.log('Archivo subido correctamente a Supabase:', data);
}

// Función para cerrar sesión
async function logout(page) {
    try {
        console.log('Cerrando sesión...');
        await page.goto('https://cobrosimple.interbank.pe/logout');
        console.log('Sesión cerrada correctamente.');
    } catch (error) {
        console.error('Error al cerrar sesión:', error);
    }
}

// Ejecución
(async () => {
    const browser = await chromium.launch({ headless: false });
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
        // Navegar a la página de login
        console.log('Navegando a la página de login...');
        await page.goto('https://cobrosimple.interbank.pe/login');

        // Ingresar credenciales
        console.log('Ingresando credenciales...');
        await page.waitForSelector('#form-label-0', { timeout: 600000 });
        await page.fill('#form-label-0', process.env.RUC);

        const passwordSelector = 'input[formcontrolname="password"], input[type="password"]';
        await page.waitForSelector(passwordSelector, { state: 'visible', timeout: 60000 });
        const passwordField = page.locator(passwordSelector).first();
        if (!(await passwordField.isEnabled())) {
            console.log('Campo de contraseña deshabilitado, habilitando...');
            await page.evaluate(() => document.querySelector('input[type="password"]').removeAttribute('disabled'));
            await page.waitForTimeout(1000);
        }
        await passwordField.type(process.env.PASSWORD, { delay: 100 });
        await page.click('button[type="submit"]');
        console.log('Credenciales ingresadas, esperando navegación...');
        await page.waitForNavigation();

        // Verificar si el login fue exitoso
        const loginSuccessSelector = 'img.perfil'; // Selector del icono de perfil
        try {
            await page.waitForSelector(loginSuccessSelector, { state: 'visible', timeout: 15000 });
            console.log('Login exitoso.');
        } catch (error) {
            console.error('Error: No se pudo verificar el login exitoso.');
            throw new Error('Login fallido');
        }

        // Cerrar el modal de comisiones si está presente (después del login)
        await closeCommissionsModal(page);

        // Manejar el survey (Saltar, Saltar, Cerrar) si está presente (después del login)
        await handleSurvey(page);

        // Descargar el archivo Excel
        await downloadExcel(page);

    } catch (error) {
        console.error('Ocurrió un error:', error);
    } finally {
        // Cerrar sesión siempre, incluso si hay un error
        await logout(page);
        await browser.close();
    }
})();