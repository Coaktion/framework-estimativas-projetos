/**
 * Máscara dos campos numéricos: formata no idioma da tela e lê de volta o que
 * a pessoa digitou (com ou sem separador de milhar).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatNumberInput, parseNumberInput } from '../number-input';

test('formatNumberInput usa o separador de milhar e o decimal do idioma', () => {
  assert.equal(formatNumberInput(150000, 'pt-BR'), '150.000');
  assert.equal(formatNumberInput(150000, 'en-US'), '150,000');
  assert.equal(formatNumberInput(150000, 'es-419'), '150,000');
  assert.equal(formatNumberInput(40.5, 'pt-BR', { decimals: true }), '40,5');
  assert.equal(formatNumberInput(40.5, 'en-US', { decimals: true }), '40.5');
});

test('formatNumberInput: vazio e inteiro arredondado', () => {
  assert.equal(formatNumberInput(null, 'pt-BR'), '');
  assert.equal(formatNumberInput(12.7, 'pt-BR'), '13');
});

test('parseNumberInput lê o que foi digitado, com ou sem milhar', () => {
  assert.equal(parseNumberInput('150.000', 'pt-BR'), 150000);
  assert.equal(parseNumberInput('150000', 'pt-BR'), 150000);
  assert.equal(parseNumberInput('150,000', 'en-US'), 150000);
  assert.equal(parseNumberInput('40,5', 'pt-BR', { decimals: true }), 40.5);
  assert.equal(parseNumberInput('40.5', 'en-US', { decimals: true }), 40.5);
  assert.equal(parseNumberInput(' 1.234,567 ', 'pt-BR', { decimals: true }), 1234.57);
});

test('parseNumberInput: vazio, texto torto e negativo', () => {
  assert.equal(parseNumberInput('', 'pt-BR'), null);
  assert.equal(parseNumberInput('   ', 'pt-BR'), null);
  assert.equal(parseNumberInput('abc', 'pt-BR'), null);
  assert.equal(parseNumberInput('1,2,3', 'pt-BR', { decimals: true }), null);
  assert.equal(parseNumberInput('-5', 'pt-BR'), null);
  assert.equal(parseNumberInput('40,5', 'pt-BR'), 41);
});

test('parseNumberInput: decimal com o separador do outro idioma (valor colado)', () => {
  assert.equal(parseNumberInput('40.5', 'pt-BR', { decimals: true }), 40.5);
  assert.equal(parseNumberInput('40,5', 'en-US', { decimals: true }), 40.5);
  assert.equal(parseNumberInput('1.500', 'pt-BR', { decimals: true }), 1500);
  assert.equal(parseNumberInput('150.000', 'pt-BR'), 150000);
});
