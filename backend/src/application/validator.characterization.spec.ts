import { validateCandidateData } from './validator';

/**
 * CHARACTERIZATION TESTS — validator.ts
 *
 * Estos tests NO describen el comportamiento deseado del validador.
 * Describen el comportamiento REAL que tiene hoy, verificado ejecutando
 * el código, incluso cuando ese comportamiento es incorrecto.
 *
 * Su propósito es servir de red de seguridad: cuando se corrijan los
 * defectos, el diff de este archivo mostrará exactamente qué cambió.
 *
 * SI UN TEST DE ESTE ARCHIVO FALLA, NO LO "ARREGLES".
 * Significa que el comportamiento del validador cambió. Decide si el
 * cambio era intencionado y actualiza el test conscientemente.
 *
 * Leyenda de etiquetas:
 *   [OK]      Comportamiento actual que parece correcto e intencionado.
 *   [LEGACY]  Comportamiento actual sospechoso o no documentado.
 *             Probablemente cambie al corregir.
 *   [RIESGO]  Comportamiento actual con impacto en datos o seguridad.
 *             Debería cambiar al corregir.
 */

const validBase = {
  firstName: 'Juan',
  lastName: 'Perez',
  email: 'juan.perez@example.com',
};

const withEducation = (overrides: any) => ({
  ...validBase,
  educations: [{ institution: 'Universidad X', title: 'Grado Y', startDate: '2020-09-01', ...overrides }],
});

const withExperience = (overrides: any) => ({
  ...validBase,
  workExperiences: [{ company: 'Empresa C', position: 'Puesto P', startDate: '2021-01-01', ...overrides }],
});

describe('validateCandidateData [CHARACTERIZATION]', () => {
  describe('bypass por data.id', () => {
    // [OK] En edición los campos siguen siendo opcionales: esa era la intención
    // documentada del código original y se ha preservado.
    it('should accept an object with only an id and no other field', () => {
      expect(() => validateCandidateData({ id: 1 })).not.toThrow();
    });

    // [OK] Un id numérico en string es aceptable: es lo que llega desde JSON/URL.
    it('should accept a numeric string id', () => {
      expect(() => validateCandidateData({ id: '5' })).not.toThrow();
    });

    // [OK] Nuevas guardas de tipo sobre el propio id.
    it('should reject a decimal id', () => {
      expect(() => validateCandidateData({ id: 1.5 })).toThrow('Invalid id');
    });

    it('should reject a negative id', () => {
      expect(() => validateCandidateData({ id: -1 })).toThrow('Invalid id');
    });

    // [OK] null se trata como ausencia de id, no como edición: valida completo.
    it('should treat a null id as a creation and validate everything', () => {
      expect(() => validateCandidateData({ id: null })).toThrow('Invalid name');
    });
  });

  describe('firstName / lastName', () => {
    // [OK] Rango de longitud y patrón aceptados.
    it('should accept a name of exactly 2 characters', () => {
      expect(() => validateCandidateData({ ...validBase, firstName: 'Ana' })).not.toThrow();
    });

    // [LEGACY] El máximo real es 100. api-spec.yaml declara maxLength 50.
    it('should accept a name of exactly 100 characters (contract says max 50)', () => {
      expect(() => validateCandidateData({ ...validBase, firstName: 'a'.repeat(100) })).not.toThrow();
    });

    it('should reject a name of 101 characters', () => {
      expect(() => validateCandidateData({ ...validBase, firstName: 'a'.repeat(101) })).toThrow('Invalid name');
    });

    it('should reject a name of 1 character', () => {
      expect(() => validateCandidateData({ ...validBase, firstName: 'A' })).toThrow('Invalid name');
    });

    // [LEGACY] No hay trim(). Una cadena de espacios cumple longitud y patrón.
    it('should accept a name made only of spaces', () => {
      expect(() => validateCandidateData({ ...validBase, firstName: '  ' })).not.toThrow();
    });

    // [LEGACY] El patrón solo cubre diacríticos castellanos. Diéresis, cedillas
    // y acentos graves de otras lenguas peninsulares y europeas se rechazan.
    it('should reject a name containing a diaeresis (Aida with umlaut)', () => {
      expect(() => validateCandidateData({ ...validBase, firstName: 'Aïda' })).toThrow('Invalid name');
    });

    it('should accept Spanish diacritics', () => {
      expect(() => validateCandidateData({ ...validBase, firstName: 'Nuñez Álvaro' })).not.toThrow();
    });

    // [LEGACY] Un número no lanza TypeError: NAME_REGEX.test() lo coacciona a string
    // y `.length` es undefined, así que solo falla por el patrón.
    it('should reject a numeric firstName with Invalid name (not a TypeError)', () => {
      expect(() => validateCandidateData({ ...validBase, firstName: 123 })).toThrow('Invalid name');
    });

    it('should reject a missing firstName', () => {
      expect(() => validateCandidateData({ lastName: 'Perez', email: 'a@b.com' })).toThrow('Invalid name');
    });

    // [LEGACY] firstName y lastName comparten mensaje: el error no dice cuál falló.
    it('should throw the same message for firstName and lastName', () => {
      expect(() => validateCandidateData({ ...validBase, lastName: '1' })).toThrow('Invalid name');
    });
  });

  describe('email', () => {
    // [OK] La regex coincide exactamente con el pattern de api-spec.yaml.
    it('should accept a standard email', () => {
      expect(() => validateCandidateData({ ...validBase, email: 'a@b.co' })).not.toThrow();
    });

    it('should reject an email with a 1-character TLD', () => {
      expect(() => validateCandidateData({ ...validBase, email: 'a@b.c' })).toThrow('Invalid email');
    });

    it('should reject an email without @', () => {
      expect(() => validateCandidateData({ ...validBase, email: 'ab.com' })).toThrow('Invalid email');
    });

    // [LEGACY] No hay límite de longitud en el validador ni en el contrato.
    // Un email de 296 caracteres pasa aquí y revienta después en la capa de BD.
    it('should accept a 296-character email', () => {
      expect(() => validateCandidateData({ ...validBase, email: 'a'.repeat(290) + '@b.com' })).not.toThrow();
    });
  });

  describe('phone', () => {
    // [OK] Móvil español: 9 dígitos empezando por 6, 7 o 9.
    it('should accept a 9-digit Spanish mobile', () => {
      expect(() => validateCandidateData({ ...validBase, phone: '612345678' })).not.toThrow();
    });

    it('should reject a phone not starting with 6, 7 or 9', () => {
      expect(() => validateCandidateData({ ...validBase, phone: '512345678' })).toThrow('Invalid phone');
    });

    // [LEGACY] api-spec.yaml declara un patrón internacional de mínimo 10 dígitos.
    // Los dos conjuntos son disjuntos: nada satisface contrato e implementación a la vez.
    it('should reject the international format declared in the contract', () => {
      expect(() => validateCandidateData({ ...validBase, phone: '+34612345678' })).toThrow('Invalid phone');
    });

    // [LEGACY] La guarda es `if (phone && ...)`: los valores falsy se saltan la validación.
    it('should accept an empty-string phone', () => {
      expect(() => validateCandidateData({ ...validBase, phone: '' })).not.toThrow();
    });

    it('should accept a null phone', () => {
      expect(() => validateCandidateData({ ...validBase, phone: null })).not.toThrow();
    });

    // [LEGACY] Un número pasa por coacción implícita de RegExp.test().
    it('should accept a numeric (non-string) phone', () => {
      expect(() => validateCandidateData({ ...validBase, phone: 612345678 })).not.toThrow();
    });
  });

  describe('address', () => {
    it('should accept an address of exactly 100 characters', () => {
      expect(() => validateCandidateData({ ...validBase, address: 'a'.repeat(100) })).not.toThrow();
    });

    it('should reject an address of 101 characters', () => {
      expect(() => validateCandidateData({ ...validBase, address: 'a'.repeat(101) })).toThrow('Invalid address');
    });
  });

  describe('educations', () => {
    it('should accept a well-formed education', () => {
      expect(() => validateCandidateData(withEducation({}))).not.toThrow();
    });

    it('should reject an empty education object', () => {
      expect(() => validateCandidateData({ ...validBase, educations: [{}] })).toThrow('Invalid institution');
    });

    it('should reject an institution over 100 characters', () => {
      expect(() => validateCandidateData(withEducation({ institution: 'a'.repeat(101) }))).toThrow('Invalid institution');
    });

    // [LEGACY] El validador corta en 100, pero prisma/schema.prisma declara
    // `title String @db.VarChar(250)`. Los dos límites no coinciden.
    it('should reject a title of 250 characters allowed by the Prisma schema', () => {
      expect(() => validateCandidateData(withEducation({ title: 'a'.repeat(250) }))).toThrow('Invalid title');
    });

    it('should reject a missing startDate', () => {
      expect(() => validateCandidateData({ ...validBase, educations: [{ institution: 'X', title: 'Y' }] })).toThrow('Invalid date');
    });

    // [LEGACY] DATE_REGEX solo valida la FORMA, no que la fecha exista.
    it('should accept the non-existent date 2024-13-45', () => {
      expect(() => validateCandidateData(withEducation({ startDate: '2024-13-45' }))).not.toThrow();
    });

    it('should reject a date in DD-MM-YYYY format', () => {
      expect(() => validateCandidateData(withEducation({ startDate: '01-01-2024' }))).toThrow('Invalid date');
    });

    it('should reject a non-zero-padded endDate', () => {
      expect(() => validateCandidateData(withEducation({ endDate: '2024-1-1' }))).toThrow('Invalid end date');
    });

    // [LEGACY] No existe validación de coherencia temporal.
    it('should accept an endDate earlier than its startDate', () => {
      expect(() => validateCandidateData(withEducation({ startDate: '2024-05-01', endDate: '2020-01-01' }))).not.toThrow();
    });

    it('should accept an empty educations array', () => {
      expect(() => validateCandidateData({ ...validBase, educations: [] })).not.toThrow();
    });

    it('should accept a null educations field', () => {
      expect(() => validateCandidateData({ ...validBase, educations: null })).not.toThrow();
    });

    // [RIESGO] tsconfig.json usa `target: es5` sin `downlevelIteration`, así que
    // TypeScript compila el `for...of` a un bucle indexado sobre `.length`.
    // Un objeto no tiene `.length`, el bucle no itera y NADA se valida en silencio.
    // Este test depende del target de compilación: subir a ES2015+ lo rompe,
    // porque entonces el for...of lanzaría "is not iterable".
    it('should silently accept a non-array educations object (ES5 downlevel artifact)', () => {
      expect(() => validateCandidateData({ ...validBase, educations: {} })).not.toThrow();
    });
  });

  describe('workExperiences', () => {
    it('should accept a well-formed experience', () => {
      expect(() => validateCandidateData(withExperience({}))).not.toThrow();
    });

    it('should reject an empty experience object', () => {
      expect(() => validateCandidateData({ ...validBase, workExperiences: [{}] })).toThrow('Invalid company');
    });

    it('should reject a missing position', () => {
      expect(() => validateCandidateData({ ...validBase, workExperiences: [{ company: 'C', startDate: '2024-01-01' }] })).toThrow('Invalid position');
    });

    it('should accept a description of exactly 200 characters', () => {
      expect(() => validateCandidateData(withExperience({ description: 'a'.repeat(200) }))).not.toThrow();
    });

    it('should reject a description of 201 characters', () => {
      expect(() => validateCandidateData(withExperience({ description: 'a'.repeat(201) }))).toThrow('Invalid description');
    });

    // [RIESGO] Mismo artefacto ES5 que en educations.
    it('should silently accept a non-array workExperiences object (ES5 downlevel artifact)', () => {
      expect(() => validateCandidateData({ ...validBase, workExperiences: {} })).not.toThrow();
    });
  });

  describe('cv', () => {
    it('should accept a cv with filePath and fileType', () => {
      expect(() => validateCandidateData({ ...validBase, cv: { filePath: '/x.pdf', fileType: 'pdf' } })).not.toThrow();
    });

    // [LEGACY] Asimetría: la guarda `Object.keys(data.cv).length > 0` de
    // validateCandidateData salta la validación de un objeto vacío, pero uno
    // parcialmente relleno sí la atraviesa y falla. "O nada, o completo".
    it('should accept an empty cv object', () => {
      expect(() => validateCandidateData({ ...validBase, cv: {} })).not.toThrow();
    });

    it('should reject a cv with filePath but no fileType', () => {
      expect(() => validateCandidateData({ ...validBase, cv: { filePath: '/x.pdf' } })).toThrow('Invalid CV data');
    });

    it('should reject a cv whose fileType is not a string', () => {
      expect(() => validateCandidateData({ ...validBase, cv: { filePath: '/x.pdf', fileType: 5 } })).toThrow('Invalid CV data');
    });

    it('should reject a string cv', () => {
      expect(() => validateCandidateData({ ...validBase, cv: 'texto' })).toThrow('Invalid CV data');
    });

    // [LEGACY] Un array vacío también supera la guarda de Object.keys.
    it('should accept an empty array as cv', () => {
      expect(() => validateCandidateData({ ...validBase, cv: [] })).not.toThrow();
    });

    it('should reject a non-empty array as cv', () => {
      expect(() => validateCandidateData({ ...validBase, cv: ['a'] })).toThrow('Invalid CV data');
    });

    // [RIESGO] No hay lista blanca de fileType ni saneado de filePath, y existe
    // un endpoint /upload que escribe ficheros.
    it('should accept an executable fileType', () => {
      expect(() => validateCandidateData({ ...validBase, cv: { filePath: '/x.exe', fileType: 'application/x-msdownload' } })).not.toThrow();
    });

    it('should accept a filePath with directory traversal', () => {
      expect(() => validateCandidateData({ ...validBase, cv: { filePath: '../../etc/passwd', fileType: 'pdf' } })).not.toThrow();
    });
  });

  describe('orden de validación', () => {
    // [LEGACY] La validación es fail-fast: lanza en el primer error y nunca
    // acumula. El cliente descubre los problemas de uno en uno.
    it('should report only the first error when several fields are invalid', () => {
      expect(() => validateCandidateData({ firstName: '1', lastName: '2', email: 'x' })).toThrow('Invalid name');
    });

    it('should validate email before phone', () => {
      expect(() => validateCandidateData({ ...validBase, email: 'x', phone: '111111111' })).toThrow('Invalid email');
    });
  });
});
